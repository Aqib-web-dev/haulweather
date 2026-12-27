import { Component, type ReactNode } from 'react'

type Props = { children: ReactNode; onError: (error: Error) => void }

// React has no hook for this. Without it, map code that fails to load would blank the whole page.
export default class MapErrorBoundary extends Component<Props, { hasFailed: boolean }> {
  state = { hasFailed: false }

  static getDerivedStateFromError() {
    return { hasFailed: true }
  }

  componentDidCatch(error: Error) {
    this.props.onError(error)
  }

  render() {
    return this.state.hasFailed ? null : this.props.children
  }
}
