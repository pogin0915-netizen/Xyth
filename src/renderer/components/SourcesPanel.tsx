import type { Settings } from '../../shared/types';
import { Sheet } from './Sheet';

export function SourcesPanel({ settings, onClose, onChange }: {
  settings: Settings; onClose(): void; onChange(settings: Settings): void;
}) {
  const toggle = (label: string, checked: boolean, next: (value: boolean) => Settings, help?: string) => (
    <label className="check" key={label}>
      <input type="checkbox" checked={checked} onChange={(event) => onChange(next(event.target.checked))} />
      <span>
        {label}
        {help && <small>{help}</small>}
      </span>
    </label>
  );
  const { lyrics, artwork } = settings;

  return (
    <Sheet title="Sources" onClose={onClose}>
      <div className="scroll sources">
        {toggle('Search online automatically', settings.autoSearch, (autoSearch) => ({ ...settings, autoSearch }),
          'Sends song titles and artist names to the services below.')}
        <h3>Lyrics</h3>
        {toggle('LRCLIB', lyrics.lrclib, (v) => ({ ...settings, lyrics: { ...lyrics, lrclib: v } }), 'Open lyrics database.')}
        {toggle('NetEase Cloud Music', lyrics.netease, (v) => ({ ...settings, lyrics: { ...lyrics, netease: v } }),
          'Unofficial web API. Often has Chinese and Japanese songs. It may stop working without notice.')}
        <h3>Covers</h3>
        {toggle('iTunes', artwork.itunes, (v) => ({ ...settings, artwork: { ...artwork, itunes: v } }),
          'Apple provides these images to promote its store.')}
        {toggle('Deezer', artwork.deezer, (v) => ({ ...settings, artwork: { ...artwork, deezer: v } }))}
        {toggle('Cover Art Archive', artwork.musicbrainz, (v) => ({ ...settings, artwork: { ...artwork, musicbrainz: v } }),
          'Found through MusicBrainz.')}
        <label className="region">
          <span>iTunes store country</span>
          <input maxLength={2} defaultValue={settings.storeRegion}
            onChange={(event) => {
              const storeRegion = event.target.value.toUpperCase();
              if (/^[A-Z]{2}$/.test(storeRegion)) onChange({ ...settings, storeRegion });
            }} />
        </label>
      </div>
    </Sheet>
  );
}
