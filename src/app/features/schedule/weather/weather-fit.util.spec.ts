import { isGoodWeather, looksOutdoor } from './weather-fit.util';

describe('looksOutdoor', () => {
  it('recognises movement tasks', () => {
    expect(looksOutdoor('跑步 5km')).toBe(true);
    expect(looksOutdoor('晚上散步')).toBe(true);
    expect(looksOutdoor('take a walk')).toBe(true);
    expect(looksOutdoor('买菜')).toBe(true);
  });

  it('keeps desk work indoors', () => {
    expect(looksOutdoor('写报告')).toBe(false);
    expect(looksOutdoor('review 代码')).toBe(false);
    expect(looksOutdoor('')).toBe(false);
  });

  it('lets an indoor word win over a movement word', () => {
    expect(looksOutdoor('写跑步计划')).toBe(false);
  });
});

describe('isGoodWeather', () => {
  it('accepts a dry, comfortable hour', () => {
    expect(isGoodWeather({ code: 0, temperature: 20 })).toBe(true);
    expect(isGoodWeather({ code: 2, temperature: 24 })).toBe(true);
  });

  it('rejects anything falling out of the sky', () => {
    expect(isGoodWeather({ code: 61, temperature: 20 })).toBe(false);
    expect(isGoodWeather({ code: 71, temperature: -1 })).toBe(false);
    expect(isGoodWeather({ code: 95, temperature: 25 })).toBe(false);
    expect(isGoodWeather({ code: 45, temperature: 20 })).toBe(false);
  });

  it('rejects uncomfortable temperatures and strong wind', () => {
    expect(isGoodWeather({ code: 0, temperature: 2 })).toBe(false);
    expect(isGoodWeather({ code: 0, temperature: 34 })).toBe(false);
    expect(isGoodWeather({ code: 0, temperature: 20, windSpeed: 55 })).toBe(false);
  });

  it('says no when there is no reading at all', () => {
    expect(isGoodWeather(undefined)).toBe(false);
  });
});
