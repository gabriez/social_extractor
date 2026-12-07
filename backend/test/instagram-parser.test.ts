import assert from 'node:assert/strict';
import { describe, it } from 'node:test';
import {
  normalizeInstagramPostUrl,
  parseInstagramSavedResponse,
} from '../src/platforms/instagram/parser.js';

describe('Instagram saved posts parser', () => {
  it('normalizes relative /p/, /reel/, and /tv/ hrefs with https://www.instagram.com', () => {
    assert.deepEqual(normalizeInstagramPostUrl('/reel/C9xYz_123/'), {
      shortcode: 'C9xYz_123',
      canonicalUrl: 'https://www.instagram.com/reel/C9xYz_123/',
    });

    assert.deepEqual(normalizeInstagramPostUrl('https://www.instagram.com/p/AbC123/?img_index=1'), {
      shortcode: 'AbC123',
      canonicalUrl: 'https://www.instagram.com/p/AbC123/',
    });

    assert.equal(normalizeInstagramPostUrl('/explore/tags/coding/'), null);
    assert.equal(normalizeInstagramPostUrl('https://example.com/reel/AbC123/'), null);
  });

  it('parses and deduplicates Instagram saved items into ExtractedItem entries', () => {
    const now = new Date('2026-12-07T16:00:00.000Z');
    const parsed = parseInstagramSavedResponse(
      {
        itemList: [
          {
            href: '/reel/REEL_001/',
            description: 'Clean TS Architecture',
          },
          {
            postUrl: 'https://www.instagram.com/reel/REEL_001/',
            description: 'Duplicate should be ignored',
          },
          {
            href: '/p/POST_002/',
            authorUsername: 'dev_ig',
            description: 'Saved Post',
          },
          {
            href: '/accounts/login/',
          },
        ],
      },
      'saved',
      now,
    );

    assert.equal(parsed.items.length, 2);
    assert.deepEqual(parsed.items[0], {
      platform: 'instagram',
      sourceType: 'saved',
      itemId: 'REEL_001',
      authorUsername: 'unknown',
      description: 'Clean TS Architecture',
      videoUrl: 'https://www.instagram.com/reel/REEL_001/',
      downloadUrl: '',
      rawJson: JSON.stringify({ href: '/reel/REEL_001/', description: 'Clean TS Architecture' }),
      extractedAt: now,
    });
    assert.equal(parsed.items[1].itemId, 'POST_002');
    assert.equal(parsed.items[1].authorUsername, 'dev_ig');
    assert.equal(parsed.items[1].videoUrl, 'https://www.instagram.com/p/POST_002/');
  });
});
