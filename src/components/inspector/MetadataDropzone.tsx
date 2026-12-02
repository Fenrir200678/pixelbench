import { useTranslation } from 'react-i18next'
import { Icon } from '../../ui/Icon.js'
import { Button } from '../../ui/Button.js'
import { useImageDrop } from './useImageDrop.js'

// PNG Info drop field as in Forge: an image dropped here is only read and shown as a thumbnail.
// The canvas keeps the open image until the image is sent to it.
export function MetadataDropzone({
  thumbnail,
  fileName,
  onFile,
  onClear
}: {
  thumbnail?: string
  fileName?: string
  onFile: (file: File) => void
  onClear: () => void
}) {
  const { t } = useTranslation()
  const drop = useImageDrop(onFile)
  return (
    <div
      className={'metadata-drop' + (drop.dragging ? ' dragging' : '') + (thumbnail ? ' filled' : '')}
      {...drop.dropProps}
    >
      <button type="button" className="metadata-drop-target" onClick={drop.pick}>
        {thumbnail ? (
          <img src={thumbnail} alt={fileName ?? ''} />
        ) : (
          <>
            <Icon name="image" />
            <span>{t('Bild hierher ziehen oder klicken, um seine Generierungsdaten zu lesen')}</span>
          </>
        )}
      </button>
      {thumbnail && (
        <Button
          className="icon metadata-drop-clear"
          icon="close"
          aria-label={t('Bild entfernen')}
          title={t('Bild entfernen')}
          onClick={onClear}
        />
      )}
      {drop.fileInput}
    </div>
  )
}
