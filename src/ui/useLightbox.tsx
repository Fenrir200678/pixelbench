import { useState } from 'react'
import { Lightbox, type LightboxItem } from './Lightbox.js'

/** Opens a lightbox from any thumbnail: open(items, index) shows them, element renders it while open. */
export function useLightbox() {
  const [state, setState] = useState<{ items: LightboxItem[]; index: number }>()
  return {
    open: (items: LightboxItem[], index = 0) => {
      if (items.length) setState({ items, index: Math.min(index, items.length - 1) })
    },
    element: state && (
      <Lightbox
        items={state.items}
        index={state.index}
        onIndex={(index) => setState({ ...state, index })}
        onClose={() => setState(undefined)}
      />
    )
  }
}
