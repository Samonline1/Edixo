export function extractVideoData(url: string): { id: string | null, startTime?: number } {
  const regExp = /^.*(youtu\.be\/|v\/|u\/\w\/|embed\/|watch\?v=|\&v=|shorts\/)([^#\&\?]*).*/;
  const match = url.match(regExp);
  let id = null;

  if (match && match[2].length === 11) {
    id = match[2];
  }
  
  let startTime: number | undefined;
  
  // Parse t= parameter (can be t=909 or t=1h2m3s)
  try {
    // Basic regex for t=123 or t=123s
    const tMatch = url.match(/[?&]t=(\d+)s?/);
    if (tMatch) {
      startTime = parseInt(tMatch[1], 10);
    } else {
      // Parse format like t=1h2m3s
      const hMatch = url.match(/[?&]t=.*(?:^|[^0-9])(\d+)h/);
      const mMatch = url.match(/[?&]t=.*(?:^|[^0-9])(\d+)m/);
      const sMatch = url.match(/[?&]t=.*(?:^|[^0-9])(\d+)s/);
      
      if (hMatch || mMatch || sMatch) {
        let total = 0;
        if (hMatch) total += parseInt(hMatch[1], 10) * 3600;
        if (mMatch) total += parseInt(mMatch[1], 10) * 60;
        if (sMatch) total += parseInt(sMatch[1], 10);
        if (total > 0) startTime = total;
      }
    }
  } catch (e) {
    console.error("Could not parse time", e);
  }

  return { id, startTime };
}

/**
 * Forces YouTube closed captions off on an iframe player instance, even when
 * the viewer's browser or video defaults have captions enabled.
 */
export function disableYoutubeCaptions(player: any) {
  if (!player) return;
  try {
    player.unloadModule?.('captions');
    player.unloadModule?.('cc');
    player.setOption?.('captions', 'track', {});
  } catch {
    // Ignore cross-origin / uninitialized module errors
  }
}

/**
 * One-time migration that shifts existing video assets' startTime 5 seconds earlier
 * (clamped at 0) so pre-buffering doesn't clip the start of the video.
 */
export function migrateExistingAssetsStartTime() {
  const MIGRATION_KEY = 'yt_assets_starttime_offset_v1';
  if (localStorage.getItem(MIGRATION_KEY)) return;

  try {
    const raw = localStorage.getItem('yt_assets');
    if (raw) {
      const assets = JSON.parse(raw);
      if (Array.isArray(assets)) {
        const updated = assets.map((asset: any) => {
          if ((!asset.type || asset.type === 'video') && typeof asset.startTime === 'number' && asset.startTime >= 5) {
            return { ...asset, startTime: asset.startTime - 5 };
          }
          return asset;
        });
        localStorage.setItem('yt_assets', JSON.stringify(updated));
      }
    }
    localStorage.setItem(MIGRATION_KEY, '1');
  } catch {
    // Ignore malformed storage
  }
}
