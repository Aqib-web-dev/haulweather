import { LEVELS, ROUTE_OUTLINE_COLOR, type Level } from './levels'

// Always beside the level's word. Styled in place, as a long trip's list has hundreds.
export default function LevelSwatch({ level }: { level: Level }) {
  return (
    <span
      aria-hidden="true"
      style={{
        display: 'inline-block',
        width: '0.8em',
        height: '0.8em',
        marginRight: '0.4em',
        border: `1px solid ${ROUTE_OUTLINE_COLOR}`,
        borderRadius: '50%',
        backgroundColor: LEVELS[level].color,
      }}
    />
  )
}
