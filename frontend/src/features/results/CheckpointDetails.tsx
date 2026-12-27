import type { Checkpoint, CheckpointWeather } from '../../api/tripApi'
import LevelSwatch from '../../common/LevelSwatch'

type CheckpointDetailsProps = {
  checkpoint: Checkpoint
  weather?: CheckpointWeather
  // False without weather when the weather service is busy or failed.
  isCheckingWeather: boolean
}

// The card on the map and the list both use this, so they can't disagree.
export default function CheckpointDetails({
  checkpoint,
  weather,
  isCheckingWeather,
}: CheckpointDetailsProps) {
  return (
    <>
      {weather && (
        <div>
          <LevelSwatch level={weather.level} />
          {/* Starts with the level's word. */}
          {weather.cause_text}
        </div>
      )}
      {!weather && isCheckingWeather && <div>Checking weather</div>}
      <div>{checkpoint.arrival_text}</div>
    </>
  )
}
