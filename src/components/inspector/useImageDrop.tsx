import { useRef, useState, type DragEvent } from 'react'

const acceptedImages = 'image/png,image/jpeg,image/webp'

/** A drop zone for one image file plus the hidden file picker behind its button. */
export function useImageDrop(onFile: (file: File) => void) {
  const input = useRef<HTMLInputElement>(null)
  const [dragging, setDragging] = useState(false)
  const dropProps = {
    'data-dragging': dragging,
    onDragOver(event: DragEvent<HTMLElement>) {
      if (!event.dataTransfer.types.includes('Files')) return
      event.preventDefault()
      event.stopPropagation()
      event.dataTransfer.dropEffect = 'copy'
      setDragging(true)
    },
    onDragLeave(event: DragEvent<HTMLElement>) {
      if (!event.currentTarget.contains(event.relatedTarget as Node | null)) setDragging(false)
    },
    onDrop(event: DragEvent<HTMLElement>) {
      event.preventDefault()
      event.stopPropagation()
      setDragging(false)
      const file = event.dataTransfer.files[0]
      if (file) onFile(file)
    }
  }
  const fileInput = (
    <input
      ref={input}
      type="file"
      accept={acceptedImages}
      hidden
      onChange={(event) => {
        const file = event.currentTarget.files?.[0]
        event.currentTarget.value = ''
        if (file) onFile(file)
      }}
    />
  )
  return { dragging, dropProps, fileInput, pick: () => input.current?.click() }
}
