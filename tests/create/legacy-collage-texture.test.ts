import { describe, expect, it } from 'vitest';
import { localizeLegallyBlondeAssetUrl, LEGALLY_BLONDE_ASSETS, KEBU_ORIGINAL_COLLAGE_ASSETS } from '../../lib/create/legally-blonde-defaults';

describe('legacy collage texture compatibility', () => {
  it.each([LEGALLY_BLONDE_ASSETS.backgroundLayer, '/templates/maylecor/paper-texture-bg.png', 'https://static.tildacdn.com/tild3639-6261-4261-b361-646339346430/_1.png'])('replaces %s with original artwork', (url) => {
    expect(localizeLegallyBlondeAssetUrl(url)).toBe(KEBU_ORIGINAL_COLLAGE_ASSETS.backgroundLayer);
  });
  it('preserves unrelated assets and empty values', () => {
    expect(localizeLegallyBlondeAssetUrl('/uploads/owner-photo.png')).toBe('/uploads/owner-photo.png');
    expect(localizeLegallyBlondeAssetUrl(null)).toBeNull();
    expect(localizeLegallyBlondeAssetUrl('  ')).toBe('');
  });
});
