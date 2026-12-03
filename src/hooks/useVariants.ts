import { useReducer } from 'react'
import type { Variant } from '../editor/generation.js'

const variantBudget = 1024 * 1024 * 1024
const initial = { items: [] as Variant[], index: -1, compare: false }
export type SessionVariants = typeof initial
type Action =
  | { type: 'add'; variant: Variant }
  | { type: 'select'; index: number }
  | { type: 'restore'; state: SessionVariants }
  | { type: 'remove'; index?: number }
  | { type: 'compare' | 'clear' }

function reducer(state: typeof initial, action: Action): typeof initial {
  const { items, index, compare } = state
  switch (action.type) {
    case 'add': {
      // Soft budget: drop the oldest variants once the pixel data exceeds 1 GB. The new variant always stays.
      const next = [...items, action.variant]
      const bytes = () => next.reduce((n, variant) => n + variant.frame.pixels.byteLength, 0)
      while (next.length > 1 && bytes() > variantBudget) next.shift()
      return { items: next, index: next.length - 1, compare: false }
    }
    case 'select':
      return { ...state, index: action.index, compare: action.index >= 0 && compare }
    case 'compare':
      return index >= 0 ? { ...state, compare: !compare } : state
    case 'remove': {
      const target = action.index ?? index
      if (target < 0 || target >= items.length) return state
      const remaining = items.filter((_, i) => i !== target)
      const nextIndex = index < 0 ? -1 : target < index ? index - 1 : Math.min(index, remaining.length - 1)
      return { items: remaining, index: nextIndex, compare: false }
    }
    case 'clear':
      return initial
    case 'restore':
      return action.state
  }
}

export function useVariants() {
  const [state, dispatch] = useReducer(reducer, initial)
  return {
    ...state,
    sessionState: state,
    selected: state.items[state.index],
    dispatch,
    deselect: () => dispatch({ type: 'select', index: -1 })
  }
}
