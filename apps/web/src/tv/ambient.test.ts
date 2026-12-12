import { describe, expect, it } from 'vitest';
import { defaultAmbientSettings, readAmbientSettings } from './ambient.ts';

describe('ambient settings', () => {
  it('migrates the existing clip, delay and sound preferences', () => {
    expect(readAmbientSettings({ clip: 'landscape', minutes: 5, sound: true })).toEqual({
      clip: 'landscape', minutes: 5, sound: true, audio: 'original', volume: 100,
    });
  });
  it('restores a downloaded scene and the new audio settings', () => {
    const saved = { clip: 'catalogue-winter', minutes: 10, sound: true, audio: 'separate', volume: 25 } as const;
    expect(readAmbientSettings(JSON.parse(JSON.stringify(saved)))).toEqual(saved);
  });
  it('chooses the default for malformed or missing preferences', () => {
    expect(readAmbientSettings(null)).toEqual(defaultAmbientSettings);
    expect(readAmbientSettings({ clip: '../unsafe', minutes: -1, volume: 200 })).toEqual(defaultAmbientSettings);
  });
});
