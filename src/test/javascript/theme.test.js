/*
 * TODO-231: light/dark theme toggle.
 *
 * AC-1 toggle button in the header, AC-2 data-theme on <html> + CSS variables (charts
 * included), AC-3 persisted in localStorage, AC-4 dark by default whatever the OS prefers.
 */
const fs = require('fs');
const path = require('path');
const { loadApp, readIndexHtml, APP_PATH } = require('./setup/loadApp');

const CSS_PATH = path.join(path.dirname(APP_PATH), 'style.css');
const STORAGE_KEY = 'ops-dashboard-theme';
const COLOUR_LITERAL = /#[0-9a-f]{3,8}\b|\brgba?\(|\bhsla?\(/i;
const THEME_BLOCK = /\[data-theme="(light|dark)"\]\s*\{[^}]*\}/g;

function currentTheme() {
  return document.documentElement.getAttribute('data-theme');
}

function toggle() {
  return document.getElementById('theme-toggle');
}

/** style.css without comments. */
function readCss() {
  return fs.readFileSync(CSS_PATH, 'utf8').replace(/\/\*[\s\S]*?\*\//g, '');
}

/** The custom properties declared in one theme block, as { '--name': 'value' }. */
function themeVariables(css, theme) {
  const block = css.match(new RegExp('\\[data-theme="' + theme + '"\\]\\s*\\{([^}]*)\\}'));
  if (!block) {
    throw new Error('style.css has no [data-theme="' + theme + '"] block');
  }
  const variables = {};
  const re = /(--[\w-]+)\s*:\s*([^;]+);/g;
  let match;
  while ((match = re.exec(block[1])) !== null) {
    variables[match[1]] = match[2].trim();
  }
  return variables;
}

/** WCAG relative luminance of a #rrggbb colour. */
function luminance(hex) {
  const n = parseInt(hex.slice(1), 16);
  const channels = [(n >> 16) & 255, (n >> 8) & 255, n & 255].map((value) => {
    const c = value / 255;
    return c <= 0.03928 ? c / 12.92 : Math.pow((c + 0.055) / 1.055, 2.4);
  });
  return 0.2126 * channels[0] + 0.7152 * channels[1] + 0.0722 * channels[2];
}

/** WCAG contrast ratio between two #rrggbb colours (1 to 21). */
function contrast(a, b) {
  const [high, low] = [luminance(a), luminance(b)].sort((x, y) => y - x);
  return (high + 0.05) / (low + 0.05);
}

beforeEach(() => {
  window.localStorage.clear();
  document.documentElement.removeAttribute('data-theme');
});

afterEach(() => {
  jest.restoreAllMocks();
  delete window.matchMedia;
});

describe('AC-1: theme toggle button in the header', () => {
  test('#theme-toggle is a plain button inside the header', async () => {
    await loadApp();
    const button = document.querySelector('#app-header #theme-toggle');
    expect(button).not.toBeNull();
    expect(button.tagName).toBe('BUTTON');
    expect(button.getAttribute('type')).toBe('button');
  });

  test('clicking switches to the other theme and back', async () => {
    await loadApp();
    expect(currentTheme()).toBe('dark');
    toggle().click();
    expect(currentTheme()).toBe('light');
    toggle().click();
    expect(currentTheme()).toBe('dark');
  });

  test('the label names the theme a click will give', async () => {
    await loadApp();
    expect(toggle().textContent).toBe('Light theme');
    expect(toggle().getAttribute('aria-label')).toBe('Switch to light theme');
    toggle().click();
    expect(toggle().textContent).toBe('Dark theme');
    expect(toggle().getAttribute('aria-label')).toBe('Switch to dark theme');
  });

  test('switching theme does not call the API again', async () => {
    const { api } = await loadApp();
    const before = api.calls.length;
    toggle().click();
    expect(api.calls.length).toBe(before);
  });
});

describe('AC-2: data-theme and CSS variables, charts included', () => {
  test('app.js holds no colour values', () => {
    expect(fs.readFileSync(APP_PATH, 'utf8')).not.toMatch(COLOUR_LITERAL);
  });

  test('outside the two theme blocks, style.css uses only variables for colour', () => {
    const css = readCss().replace(THEME_BLOCK, '');
    const hardcoded = [];
    const re = /([\w-]+)\s*:\s*([^;{}]+);/g;
    let match;
    while ((match = re.exec(css)) !== null) {
      if (COLOUR_LITERAL.test(match[2])) {
        hardcoded.push(match[1] + ': ' + match[2].trim());
      }
    }
    expect(hardcoded).toEqual([]);
  });

  test('the light and dark themes define the same variables', () => {
    const css = readCss();
    const light = Object.keys(themeVariables(css, 'light')).sort();
    const dark = Object.keys(themeVariables(css, 'dark')).sort();
    expect(light.length).toBeGreaterThan(0);
    expect(dark).toEqual(light);
  });

  test('the chart bars, labels and values take their colour from theme variables', () => {
    const css = readCss();
    expect(css).toMatch(/\.chart-svg \.bar\s*\{[^}]*fill:\s*var\(--chart-bar\)/);
    expect(css).toMatch(/\.chart-svg \.bar\.warn\s*\{[^}]*fill:\s*var\(--chart-bar-warn\)/);
    expect(css).toMatch(/\.chart-svg \.bar-label\s*\{[^}]*fill:\s*var\(--chart-label\)/);
    expect(css).toMatch(/\.chart-svg \.bar-value\s*\{[^}]*fill:\s*var\(--chart-value\)/);
  });

  test.each(['light', 'dark'])('chart bars, labels and values are readable in the %s theme', (theme) => {
    const vars = themeVariables(readCss(), theme);
    // WCAG AA against the chart card: 4.5:1 for text, 3:1 for graphical objects.
    expect(contrast(vars['--chart-label'], vars['--surface'])).toBeGreaterThanOrEqual(4.5);
    expect(contrast(vars['--chart-value'], vars['--surface'])).toBeGreaterThanOrEqual(4.5);
    expect(contrast(vars['--chart-bar'], vars['--surface'])).toBeGreaterThanOrEqual(3);
    expect(contrast(vars['--chart-bar-warn'], vars['--surface'])).toBeGreaterThanOrEqual(3);
  });
});

describe('AC-3: the choice is persisted in localStorage', () => {
  test('a click stores the chosen theme', async () => {
    await loadApp();
    toggle().click();
    expect(window.localStorage.getItem(STORAGE_KEY)).toBe('light');
    toggle().click();
    expect(window.localStorage.getItem(STORAGE_KEY)).toBe('dark');
  });

  test('a stored theme is restored on load, label included', async () => {
    window.localStorage.setItem(STORAGE_KEY, 'light');
    await loadApp();
    expect(currentTheme()).toBe('light');
    expect(toggle().textContent).toBe('Dark theme');
  });

  test('the toggle still works when localStorage throws', async () => {
    jest.spyOn(Storage.prototype, 'getItem').mockImplementation(() => { throw new Error('denied'); });
    jest.spyOn(Storage.prototype, 'setItem').mockImplementation(() => { throw new Error('denied'); });
    await loadApp();
    expect(currentTheme()).toBe('dark');
    toggle().click();
    expect(currentTheme()).toBe('light');
  });
});

describe('AC-4: dark by default, whatever the OS prefers', () => {
  test('dark when nothing is stored, even if the OS prefers light', async () => {
    window.matchMedia = jest.fn((query) => ({
      matches: /prefers-color-scheme:\s*light/.test(query),
      media: query,
      addEventListener: () => {},
      removeEventListener: () => {}
    }));
    await loadApp();
    expect(currentTheme()).toBe('dark');
    expect(window.localStorage.getItem(STORAGE_KEY)).toBeNull();
  });

  test('index.html ships with data-theme="dark", so the first paint is dark', () => {
    expect(readIndexHtml()).toMatch(/<html[^>]*\sdata-theme="dark"/);
  });

  describe('the inline script in <head> applies the stored theme before first paint', () => {
    /** Run the inline <head> script against the page as shipped (data-theme="dark"). */
    function runHeadScript() {
      const head = readIndexHtml().match(/<head>([\s\S]*?)<\/head>/)[1];
      const inline = head.match(/<script>([\s\S]*?)<\/script>/);
      expect(inline).not.toBeNull();
      document.documentElement.setAttribute('data-theme', 'dark');
      new Function(inline[1])();
      return currentTheme();
    }

    test('it runs before the stylesheet is applied', () => {
      const head = readIndexHtml().match(/<head>([\s\S]*?)<\/head>/)[1];
      expect(head.indexOf('<script>')).toBeGreaterThan(-1);
      expect(head.indexOf('<script>')).toBeLessThan(head.indexOf('style.css'));
    });

    test('a stored light theme is applied straight away', () => {
      window.localStorage.setItem(STORAGE_KEY, 'light');
      expect(runHeadScript()).toBe('light');
    });

    test('nothing stored or an unknown value leaves the shipped dark theme', () => {
      expect(runHeadScript()).toBe('dark');
      window.localStorage.setItem(STORAGE_KEY, 'sepia');
      expect(runHeadScript()).toBe('dark');
    });

    test('a throwing localStorage does not break the page', () => {
      jest.spyOn(Storage.prototype, 'getItem').mockImplementation(() => { throw new Error('denied'); });
      expect(runHeadScript()).toBe('dark');
    });
  });

  test('an unknown stored value falls back to dark', async () => {
    window.localStorage.setItem(STORAGE_KEY, 'sepia');
    await loadApp();
    expect(currentTheme()).toBe('dark');
  });
});
