import type { CallStatus, ThemeName } from '../types'

// Palette tokens sampled from the reference set. Red-on-black is the base,
// cyan the interactive accent, yellow the one emphasis per region.
export type Palette = {
  panel: string
  line: string
  dim: string
  alert: string
  cyan: string
  hot: string
  teal: string
  yellow: string
  green: string
  orange: string
  ink: string
}

const RED: Palette = {
  panel: '#120C0C',
  line: '#E43C3C',
  dim: '#600018',
  alert: '#F00C3C',
  cyan: '#30D8F0',
  hot: '#00F0F0',
  teal: '#245460',
  yellow: '#F0F000',
  green: '#18E478',
  orange: '#F06C00',
  ink: '#000000',
}

// "Clouds" variant: the magenta/violet glow frame swaps in for the red lines.
const CLOUDS: Palette = {
  ...RED,
  panel: '#140A14',
  line: '#C83CF0',
  dim: '#601854',
}

export const palette = (name: ThemeName): Palette => (name === 'clouds' ? CLOUDS : RED)

// Status colors are fixed: cyan running, green done, red.alert failed or
// denied, orange waiting on the person.
export const statusColor = (p: Palette, status: CallStatus | string): string => {
  switch (status) {
    case 'running':
    case 'pending':
      return p.cyan
    case 'done':
    case 'completed':
    case 'idle':
      return p.green
    case 'waiting':
      return p.orange
    default:
      return p.alert
  }
}
