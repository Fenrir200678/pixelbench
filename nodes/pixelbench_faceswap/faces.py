"""Face detection, alignment, recognition and swapping with ONNX Runtime, without the insightface package.

The models are the usual ones from insightface's buffalo_l pack (SCRFD det_10g, ArcFace w600k_r50) and an
inswapper-style 128 px swap model. Each runs as a plain ONNX Runtime session.
"""

import os
import threading

import cv2
import numpy as np
import onnxruntime

# ArcFace's five reference landmarks for a 112 px crop: eyes, nose tip, mouth corners.
ARCFACE_POINTS = np.array(
    [
        [38.2946, 51.6963],
        [73.5318, 51.5014],
        [56.0252, 71.7366],
        [41.5493, 92.3655],
        [70.7299, 92.2041],
    ],
    dtype=np.float32,
)

_sessions = {}
_lock = threading.Lock()
_dlls_loaded = False


def _providers():
    available = onnxruntime.get_available_providers()
    preferred = [
        "CUDAExecutionProvider",
        "CoreMLExecutionProvider",
        "CPUExecutionProvider",
    ]
    return [name for name in preferred if name in available] or available


def session(path):
    """One cached session per model file. ONNX Runtime 1.21+ can reuse the CUDA libraries that PyTorch loaded."""
    global _dlls_loaded
    with _lock:
        if not _dlls_loaded and hasattr(onnxruntime, "preload_dlls"):
            try:
                onnxruntime.preload_dlls()
            except Exception:  # Falls back to the CPU provider below.
                pass
            _dlls_loaded = True
        if path not in _sessions:
            options = onnxruntime.SessionOptions()
            options.log_severity_level = 3
            try:
                _sessions[path] = onnxruntime.InferenceSession(
                    path, options, providers=_providers()
                )
            except (
                Exception
            ):  # Missing GPU libraries, for example a CUDA build that does not match.
                _sessions[path] = onnxruntime.InferenceSession(
                    path, options, providers=["CPUExecutionProvider"]
                )
        return _sessions[path]


def unload():
    with _lock:
        _sessions.clear()


def similarity_transform(source, target):
    """Least-squares similarity (Umeyama) that maps source points onto target points, as a 2x3 matrix."""
    count = source.shape[0]
    mean_s, mean_t = source.mean(0), target.mean(0)
    centered_s, centered_t = source - mean_s, target - mean_t
    covariance = centered_t.T @ centered_s / count
    u, singular, vt = np.linalg.svd(covariance)
    sign = np.ones(2)
    if np.linalg.det(covariance) < 0:
        sign[-1] = -1
    rotation = u @ np.diag(sign) @ vt
    scale = (singular * sign).sum() / centered_s.var(0).sum()
    matrix = np.zeros((2, 3), dtype=np.float32)
    matrix[:, :2] = scale * rotation
    matrix[:, 2] = mean_t - scale * rotation @ mean_s
    return matrix


def align_matrix(landmarks, size):
    """The ArcFace crop of a face: 112 px for recognition, 128 px (shifted by 8 px) for the swap model."""
    if size % 112 == 0:
        points = ARCFACE_POINTS * (size / 112)
    else:
        points = ARCFACE_POINTS * (size / 128)
        points[:, 0] += 8 * size / 128
    return similarity_transform(landmarks.astype(np.float32), points)


class Detector:
    """SCRFD with three strides and two anchors per cell, as in insightface's det_10g.onnx."""

    size = 640
    strides = (8, 16, 32)

    def __init__(self, path):
        self.session = session(path)
        self.input = self.session.get_inputs()[0].name

    def detect(self, image, threshold=0.5):
        """Faces in an RGB uint8 image as (box, score, landmarks), largest first."""
        faces = self._detect(image, threshold)
        if faces:
            return faces
        # SCRFD misses faces that fill the frame, such as close crops. A border makes them smaller.
        pad = max(image.shape[:2]) // 2
        padded = cv2.copyMakeBorder(
            image, pad, pad, pad, pad, cv2.BORDER_CONSTANT, value=0
        )
        return [
            (box - pad, score, points - pad)
            for box, score, points in self._detect(padded, threshold)
        ]

    def _detect(self, image, threshold):
        height, width = image.shape[:2]
        scale = self.size / max(height, width)
        resized = cv2.resize(image, (round(width * scale), round(height * scale)))
        canvas = np.zeros((self.size, self.size, 3), dtype=np.uint8)
        canvas[: resized.shape[0], : resized.shape[1]] = resized
        blob = ((canvas.astype(np.float32) - 127.5) / 128.0).transpose(2, 0, 1)[None]
        outputs = self.session.run(None, {self.input: blob})
        boxes, scores, points = [], [], []
        for index, stride in enumerate(self.strides):
            score = outputs[index].reshape(-1)
            box = outputs[index + 3].reshape(-1, 4) * stride
            kps = outputs[index + 6].reshape(-1, 10) * stride
            cells = self.size // stride
            grid = (
                np.stack(np.mgrid[:cells, :cells][::-1], axis=-1).reshape(-1, 2)
                * stride
            )
            centers = np.repeat(grid, 2, axis=0).astype(np.float32)
            keep = score >= threshold
            centers, box, kps = centers[keep], box[keep], kps[keep]
            boxes.append(np.hstack([centers - box[:, :2], centers + box[:, 2:]]))
            points.append((kps.reshape(-1, 5, 2) + centers[:, None]))
            scores.append(score[keep])
        boxes = np.vstack(boxes) / scale
        points = np.vstack(points) / scale
        scores = np.concatenate(scores)
        keep = cv2.dnn.NMSBoxes(
            [
                [float(x0), float(y0), float(x1 - x0), float(y1 - y0)]
                for x0, y0, x1, y1 in boxes
            ],
            scores.tolist(),
            threshold,
            0.4,
        )
        faces = [
            (boxes[i], float(scores[i]), points[i]) for i in np.array(keep).reshape(-1)
        ]
        faces.sort(
            key=lambda face: -(face[0][2] - face[0][0]) * (face[0][3] - face[0][1])
        )
        return faces


class Recognizer:
    """ArcFace embedding of a 112 px aligned face, L2-normalized."""

    def __init__(self, path):
        self.session = session(path)
        self.input = self.session.get_inputs()[0].name

    def embed(self, image, landmarks):
        crop = cv2.warpAffine(
            image, align_matrix(landmarks, 112), (112, 112), borderValue=0.0
        )
        blob = ((crop.astype(np.float32) - 127.5) / 127.5).transpose(2, 0, 1)[None]
        embedding = self.session.run(None, {self.input: blob})[0].reshape(-1)
        return embedding / np.linalg.norm(embedding)


class Gender:
    """insightface's genderage model: a 96 px crop around the face box, raw RGB values (the model normalizes)."""

    size = 96

    def __init__(self, path):
        self.session = session(path)
        self.input = self.session.get_inputs()[0].name

    def classify(self, image, box):
        """'female' or 'male' for one face box."""
        x0, y0, x1, y1 = box
        side = max(x1 - x0, y1 - y0) * 1.5
        scale = self.size / side
        cx, cy = (x0 + x1) / 2, (y0 + y1) / 2
        matrix = np.array(
            [
                [scale, 0, self.size / 2 - cx * scale],
                [0, scale, self.size / 2 - cy * scale],
            ],
            np.float32,
        )
        crop = cv2.warpAffine(image, matrix, (self.size, self.size), borderValue=0.0)
        blob = crop.astype(np.float32).transpose(2, 0, 1)[None]
        scores = self.session.run(None, {self.input: blob})[0][0]
        return "male" if scores[1] > scores[0] else "female"


def by_gender(faces, image, gender, wanted):
    """Faces of the wanted gender, or all of them for 'no'. Keeps the largest-first order."""
    if wanted == "no":
        return faces
    return [face for face in faces if gender.classify(image, face[0]) == wanted]


def _swap_matrix(path):
    """inswapper models store the embedding projection as their last initializer."""
    import onnx
    from onnx import numpy_helper

    model = onnx.load(path)
    return numpy_helper.to_array(model.graph.initializer[-1])


_projections = {}


class Swapper:
    """inswapper (128 px, projected embedding, range 0 to 1) or hyperswap (256 px, plain embedding, range -1 to 1)."""

    def __init__(self, path):
        self.session = session(path)
        self.hyperswap = "hyperswap" in os.path.basename(path).lower()
        self.projection = None
        if not self.hyperswap:
            with _lock:
                if path not in _projections:
                    _projections[path] = _swap_matrix(path)
            self.projection = _projections[path]
        inputs = {item.name: item for item in self.session.get_inputs()}
        self.target = (
            "target" if "target" in inputs else self.session.get_inputs()[0].name
        )
        self.source = (
            "source" if "source" in inputs else self.session.get_inputs()[1].name
        )
        side = inputs[self.target].shape[2]
        self.size = side if isinstance(side, int) else (256 if self.hyperswap else 128)

    def swap(self, image, landmarks, embedding, grow=0, feather=16):
        """Swaps one face of an RGB uint8 image. Returns the swapped image and the blend mask in image pixels."""
        size = self.size
        matrix = align_matrix(landmarks, size)
        crop = cv2.warpAffine(image, matrix, (size, size), borderValue=0.0)
        blob = (crop.astype(np.float32) / 255.0).transpose(2, 0, 1)[None]
        latent = embedding.reshape(1, -1)
        if self.projection is not None:
            latent = latent @ self.projection
        latent = (latent / np.linalg.norm(latent)).astype(np.float32)
        if self.hyperswap:
            blob = (blob - 0.5) / 0.5
        outputs = self.session.run(None, {self.target: blob, self.source: latent})
        result = outputs[0][0]
        # hyperswap also predicts where the face is. inswapper relies on the crop alone.
        face_mask = (
            outputs[1][0, 0].clip(0, 1) if self.hyperswap and len(outputs) > 1 else None
        )
        if self.hyperswap:
            result = result * 0.5 + 0.5
        swapped = (result.transpose(1, 2, 0).clip(0, 1) * 255).round().astype(np.uint8)
        alpha = blend_mask(image.shape[:2], matrix, size, face_mask, grow, feather)
        return paste_back(image, swapped, matrix, alpha), alpha


def _disk(radius):
    return cv2.getStructuringElement(
        cv2.MORPH_ELLIPSE, (2 * radius + 1, 2 * radius + 1)
    )


def blend_mask(shape, matrix, size, face_mask=None, grow=0, feather=16):
    """Where a crop replaces the image, 0 to 1 in image pixels.

    The face mask of the swap model, or the crop eroded as insightface does, grown or shrunk by `grow` pixels and
    blurred over `feather` pixels. It never reaches the crop's own edge, where the warped crop has no pixels.
    """
    height, width = shape
    inverse = cv2.invertAffineTransform(matrix)
    box = cv2.warpAffine(
        np.ones((size, size), np.float32), inverse, (width, height), borderValue=0
    )
    rows, cols = np.where(box > 0.5)
    if not len(rows):
        return np.zeros(shape, np.float32)
    extent = int(np.sqrt((rows.max() - rows.min() + 1) * (cols.max() - cols.min() + 1)))
    if face_mask is None:
        mask = cv2.erode(box, _disk(max(extent // 20, 5)))
    else:
        crop = cv2.resize(
            face_mask.astype(np.float32), (size, size), interpolation=cv2.INTER_LINEAR
        )
        # The predicted mask is soft inside the face too. Used as is, the old eyes and wrinkles shine through, so only
        # the feather below softens its edge.
        crop = (crop > 0.5).astype(np.float32)
        mask = cv2.warpAffine(crop, inverse, (width, height), borderValue=0)
    if grow > 0:
        mask = cv2.dilate(mask, _disk(grow))
    elif grow < 0:
        mask = cv2.erode(mask, _disk(-grow))
    # The blur spreads about twice its sigma, so the mask keeps that distance from the crop edge.
    sigma = feather / 2
    margin = max(int(round(2 * sigma)), 2)
    mask = np.minimum(mask, cv2.erode(box, _disk(margin)))
    if sigma > 0:
        mask = cv2.GaussianBlur(mask, (0, 0), sigma)
    return mask.clip(0, 1)


def paste_back(image, face, matrix, alpha):
    """Warps a crop back into the image and blends it in with a mask in image pixels."""
    height, width = image.shape[:2]
    warped = cv2.warpAffine(
        face, cv2.invertAffineTransform(matrix), (width, height), borderValue=0.0
    )
    alpha = alpha[..., None]
    return (warped * alpha + image * (1 - alpha)).round().astype(np.uint8)


def models_folder():
    return os.environ.get("PIXELBENCH_MODELS", "")
