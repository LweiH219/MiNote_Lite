import { MiNoteBridgeAPI } from '@shared/types'

declare global {
  interface Window {
    minote: MiNoteBridgeAPI & {
      onQuickFocus: (cb: () => void) => () => void
    }
  }
}
