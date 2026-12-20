import { describe, expect, it } from 'vitest';
import { MATCH_CLOCK_SCALE, MATCH_TICK } from '../src/game/constants';
import {
  MAX_PLAYBACK_SPEED,
  PLAYBACK_SPEEDS,
  formatPlaybackSpeed,
  speedForTargetMinutes,
  targetMinutesForSpeed,
} from '../src/game/playback';

describe('match playback timing', () => {
  it('1× is real time: one match second per real second', () => {
    expect(MATCH_CLOCK_SCALE).toBe(1);
    expect(MATCH_TICK).toBeCloseTo(1 / 90, 12);
    expect(60 / (MATCH_CLOCK_SCALE * 1)).toBe(60);
  });

  it('playback presets start at real time and fast-forward only', () => {
    expect(PLAYBACK_SPEEDS[0]).toBe(1);
    expect([...PLAYBACK_SPEEDS]).toEqual([...PLAYBACK_SPEEDS].sort((a, b) => a - b));
    expect(new Set(PLAYBACK_SPEEDS).size).toBe(PLAYBACK_SPEEDS.length);
    expect(Math.max(...PLAYBACK_SPEEDS)).toBeLessThanOrEqual(MAX_PLAYBACK_SPEED);
  });

  it('maps target full-match minutes to a playback multiplier', () => {
    expect(speedForTargetMinutes(90)).toBe(1);
    expect(speedForTargetMinutes(45)).toBe(2);
    expect(speedForTargetMinutes(30)).toBe(3);
    expect(speedForTargetMinutes(15)).toBe(6);
    expect(speedForTargetMinutes(60)).toBe(1.5);
    expect(targetMinutesForSpeed(4)).toBe(22.5);
    expect(targetMinutesForSpeed(1)).toBe(90);
  });

  it('round-trips custom durations and clamps them to the 1–90 minute range', () => {
    for (const minutes of [1, 2, 15, 20, 30, 45, 60, 90]) {
      expect(targetMinutesForSpeed(speedForTargetMinutes(minutes))).toBeCloseTo(minutes, 10);
    }
    expect(speedForTargetMinutes(0)).toBe(90);
    expect(speedForTargetMinutes(999)).toBe(1);
  });

  it('formats integer and fractional multipliers for controls', () => {
    expect(formatPlaybackSpeed(1)).toBe('1×');
    expect(formatPlaybackSpeed(4)).toBe('4×');
    expect(formatPlaybackSpeed(4.5)).toBe('4.5×');
    expect(formatPlaybackSpeed(3)).toBe('3×');
  });
});
