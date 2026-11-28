import assert from 'node:assert/strict';
import { execFileSync } from 'node:child_process';
import { createHash } from 'node:crypto';
import { readFileSync } from 'node:fs';
import { test } from 'node:test';
import { URL } from 'node:url';
import { JSDOM } from 'jsdom';

const script = readFileSync(new URL('../script.js', import.meta.url), 'utf8');

test('filters nested menu instructions per reader', () => {
  const php = String.raw`
    define('DOKU_INC', '/');
    require $argv[1];
    $instructions = json_decode($argv[2], true);
    $denied = json_decode($argv[3], true);
    echo json_encode(_tpl_filter_menu_instructions($instructions, fn($id) => !in_array($id, $denied, true)));
  `;
  const entry = (type, argument) => [type, argument ? [argument] : [], 0];
  const item = (label, children = []) => [
    entry('listitem_open'),
    entry('listcontent_open'),
    entry(label[0], label[1]),
    entry('listcontent_close'),
    ...children,
    entry('listitem_close'),
  ];
  const list = (...items) => [
    entry('listu_open'),
    ...items.flat(),
    entry('listu_close'),
  ];
  const instructions = list(
    item(['internallink', 'secret'], list(item(['internallink', 'public']))),
    item(['cdata', 'Group'], list(item(['internallink', 'secret-child']))),
    item(['internallink', 'missing']),
    item(['externallink', 'https://example.com']),
  );
  const filter = (denied) =>
    JSON.parse(
      execFileSync(
        'php',
        [
          '-r',
          php,
          new URL('../tpl_functions.php', import.meta.url).pathname,
          JSON.stringify(instructions),
          JSON.stringify(denied),
        ],
        { encoding: 'utf8' },
      ),
    );
  const restricted = JSON.stringify(filter(['secret', 'secret-child']));
  assert.doesNotMatch(restricted, /secret|public|Group/);
  assert.match(restricted, /missing/);
  assert.match(restricted, /example.com/);
  assert.match(JSON.stringify(filter([])), /secret-child/);
});

test('renders menu instructions separately for each user and resolves targets', () => {
  const php = String.raw`
    namespace dokuwiki\File {
      class PageResolver {
        public function __construct(private $context) {}
        public function resolveId($id, $rev = '', $date = false) { return 'section:' . $id; }
      }
    }
    namespace {
      define('DOKU_INC', '/');
      define('AUTH_READ', 1);
      $ID = 'current';
      $TOC = ['original'];
      $denied = [];
      $instructions = json_decode($argv[2], true);
      function tpl_getConf($key) { return 'section:menu'; }
      function wikiFN($id) { return __DIR__ . '/tpl_functions.php'; }
      function auth_quickaclcheck($id) { global $denied; return in_array($id, $denied, true) ? 0 : 1; }
      function p_cached_instructions($file, $cached, $id) { global $instructions; return $instructions; }
      function p_render($mode, $instructions, &$info) {
        global $TOC;
        $TOC = ['changed'];
        return json_encode($instructions);
      }
      require $argv[1];
      $output = [];
      foreach ([['section:private'], [], ['section:menu']] as $denied) {
        ob_start();
        _tpl_navigation();
        $output[] = ob_get_clean();
      }
      echo json_encode([$output, $ID, $TOC]);
    }
  `;
  const instructions = [
    ['listu_open', [], 0],
    ['listitem_open', [1], 0],
    ['listcontent_open', [], 0],
    ['internallink', ['private?view=1#heading', 'Private'], 0],
    ['listcontent_close', [], 0],
    ['listitem_close', [], 0],
    ['listitem_open', [1], 0],
    ['listcontent_open', [], 0],
    ['internallink', ['missing', 'Missing'], 0],
    ['listcontent_close', [], 0],
    ['listitem_close', [], 0],
    ['listu_close', [], 0],
  ];
  const [output, id, toc] = JSON.parse(
    execFileSync(
      'php',
      [
        '-r',
        php,
        new URL('../tpl_functions.php', import.meta.url).pathname,
        JSON.stringify(instructions),
      ],
      { encoding: 'utf8' },
    ),
  );
  assert.doesNotMatch(output[0], /private/i);
  assert.match(output[0], /missing/);
  assert.match(output[1], /private/);
  assert.equal(output[2], '');
  assert.equal(id, 'current');
  assert.deepEqual(toc, ['original']);
});

test('exposes header colors for both appearance modes', () => {
  const ini = new URL('../style.ini', import.meta.url).pathname;
  const language = new URL('../lang/en/lang.php', import.meta.url).pathname;
  const settings = JSON.parse(
    execFileSync(
      'php',
      [
        '-r',
        '$style = parse_ini_file($argv[1], true); $lang = []; include $argv[2]; echo json_encode([$style["replacements"], $lang]);',
        ini,
        language,
      ],
      { encoding: 'utf8' },
    ),
  );
  const css = readFileSync(
    new URL('../css/zenlike.css', import.meta.url),
    'utf8',
  );
  const darkCss = readFileSync(
    new URL('../css/zenlike_dark.css', import.meta.url),
    'utf8',
  );
  for (const [mode, stylesheet] of [
    ['', css],
    ['dark_', darkCss],
  ]) {
    for (const part of ['background', 'text']) {
      const key = `__${mode}header_${part}__`;
      assert.match(settings[0][key], /^#[0-9a-f]{6}$/i);
      assert.ok(settings[1][key]);
      assert.ok(stylesheet.includes(`--zenlike-header-${part}: ${key};`));
    }
  }
});

test('orders and describes every styling option', () => {
  const ini = new URL('../style.ini', import.meta.url).pathname;
  const language = new URL('../lang/en/lang.php', import.meta.url).pathname;
  const settings = JSON.parse(
    execFileSync(
      'php',
      [
        '-r',
        '$style = parse_ini_file($argv[1], true); $lang = []; include $argv[2]; echo json_encode([array_keys($style["replacements"]), $style["replacements"], $lang]);',
        ini,
        language,
      ],
      { encoding: 'utf8' },
    ),
  );
  assert.deepEqual(settings[0], [
    '__site_width__',
    '__sidebar_width__',
    '__content_font_size__',
    '__navigation_font_size__',
    '__submenu_font_size__',
    '__outer_background__',
    '__dark_outer_background__',
    '__header_background__',
    '__dark_header_background__',
    '__header_text__',
    '__dark_header_text__',
    '__background__',
    '__dark_page__',
    '__text__',
    '__dark_text__',
    '__background_alt__',
    '__dark_surface__',
    '__text_alt__',
    '__dark_text_alt__',
    '__background_neu__',
    '__dark_background_neu__',
    '__text_neu__',
    '__dark_text_neu__',
    '__border__',
    '__dark_border__',
    '__link__',
    '__dark_link__',
    '__existing__',
    '__dark_existing__',
    '__missing__',
    '__dark_missing__',
    '__highlight__',
    '__dark_highlight__',
  ]);
  for (const key of settings[0]) assert.ok(settings[2][key], key);
  assert.equal(settings[1].__navigation_font_size__, '0.875em');
  assert.equal(settings[1].__submenu_font_size__, '0.7em');
  assert.match(
    readFileSync(new URL('../css/zenlike.css', import.meta.url), 'utf8'),
    /font-size: __navigation_font_size__;/,
  );
  assert.match(
    readFileSync(new URL('../css/zenlike.css', import.meta.url), 'utf8'),
    /font-size: __submenu_font_size__;/,
  );
  assert.match(
    readFileSync(new URL('../css/zenlike.css', import.meta.url), 'utf8'),
    /width: max-content;/,
  );
  for (const language of ['en', 'de', 'eo', 'it']) {
    const label = execFileSync(
      'php',
      [
        '-r',
        '$lang = []; include $argv[1]; echo $lang["__submenu_font_size__"] ?? "";',
        new URL(`../lang/${language}/lang.php`, import.meta.url).pathname,
      ],
      { encoding: 'utf8' },
    );
    assert.ok(label, language);
  }
  assert.match(settings[1].__dark_highlight__, /^#[0-9a-f]{6}$/i);
  assert.match(
    readFileSync(new URL('../css/zenlike_dark.css', import.meta.url), 'utf8'),
    /--zenlike-highlight: __dark_highlight__;/,
  );
});

test('groups visual template settings separately from navigation tools', async () => {
  const settings = [
    'discussionPage',
    'menuid',
    'showHeaderPicture',
    'headerPicture',
    'pageBackground',
    'pageBackgroundImage',
    'pageBackgroundSize',
  ];
  const rows = settings
    .map(
      (key) =>
        `<tr><td><label>${key}</label></td><td><input name="config[tpl____zenlikeng____${key}]"></td></tr>`,
    )
    .join('');
  const dom = new JSDOM(
    `<body data-appearance-label="Appearance" data-navigation-label="Navigation and tools"><div id="config__manager"><fieldset id="tpl____zenlikeng____tpl_settings_name"><legend>Zenlikeng</legend><div class="table"><table class="inline"><tbody>${rows}</tbody></table></div></fieldset></div></body>`,
    { runScripts: 'outside-only' },
  );
  dom.window.eval(script);
  await new Promise((resolve) =>
    dom.window.document.addEventListener('DOMContentLoaded', resolve),
  );

  const fieldSets = dom.window.document.querySelectorAll(
    '#config__manager fieldset',
  );
  assert.deepEqual(
    [...fieldSets].map(
      (fieldset) => fieldset.querySelector('legend').textContent,
    ),
    ['Appearance', 'Navigation and tools'],
  );
  assert.deepEqual(
    [...fieldSets[0].querySelectorAll('input')].map((input) => input.name),
    [
      'config[tpl____zenlikeng____showHeaderPicture]',
      'config[tpl____zenlikeng____headerPicture]',
      'config[tpl____zenlikeng____pageBackground]',
      'config[tpl____zenlikeng____pageBackgroundImage]',
      'config[tpl____zenlikeng____pageBackgroundSize]',
    ],
  );
  assert.deepEqual(
    [...fieldSets[1].querySelectorAll('input')].map((input) => input.name),
    [
      'config[tpl____zenlikeng____discussionPage]',
      'config[tpl____zenlikeng____menuid]',
    ],
  );
  dom.window.close();
});

test('organizes styling options into light and dark columns', async () => {
  const rows = [
    ['__site_width__', 'Layout: site width'],
    ['__content_font_size__', 'Layout: content font size'],
    ['__navigation_font_size__', 'Layout: navigation font size'],
    ['__submenu_font_size__', 'Layout: submenu font size'],
    ['__text__', 'Light mode: Page: text'],
    ['__background__', 'Light mode: Page: background'],
    ['__custom__', 'Custom option'],
    ['__dark_page__', 'Dark mode: Page: background'],
    ['__dark_text__', 'Dark mode: Page: text'],
  ]
    .map(
      ([key, label]) =>
        `<tr><td><label for="id_${key}">${label}</label></td><td><input id="id_${key}" name="tpl[${key}]" value="${key}"></td></tr>`,
    )
    .join('');
  const dom = new JSDOM(
    `<div id="plugin__styling"><form class="styling"><table><tbody>${rows}</tbody></table></form></div>`,
    { runScripts: 'outside-only' },
  );
  dom.window.eval(script);
  await new Promise((resolve) =>
    dom.window.document.addEventListener('DOMContentLoaded', resolve),
  );

  const layout = dom.window.document.querySelector('.zenlike-styling-layout');
  assert.equal(
    layout.querySelector('.zenlike-styling-group th').textContent,
    'Layout',
  );
  assert.deepEqual(
    [...layout.querySelectorAll('.zenlike-styling-setting th')].map(
      (cell) => cell.textContent,
    ),
    [
      'site width',
      'content font size',
      'navigation font size',
      'submenu font size',
    ],
  );
  const table = dom.window.document.querySelector(
    'table:not(.zenlike-styling-layout)',
  );
  assert.deepEqual(
    [...table.querySelectorAll('thead th')].map((cell) => cell.textContent),
    ['', 'Light mode', 'Dark mode'],
  );
  assert.deepEqual(
    [...table.querySelectorAll('.zenlike-styling-group')].map((row) =>
      row.textContent.trim(),
    ),
    ['Page'],
  );
  assert.deepEqual(
    [...table.querySelectorAll('input')].map((input) => input.name),
    [
      'tpl[__background__]',
      'tpl[__dark_page__]',
      'tpl[__text__]',
      'tpl[__dark_text__]',
      'tpl[__custom__]',
    ],
  );
  assert.equal(
    table.querySelector('input[name="tpl[__custom__]"]').value,
    '__custom__',
  );
  dom.window.close();
});

test('keeps copy feedback visible and updates its accessible tooltip', async () => {
  const dom = new JSDOM(
    '<div class="dokuwiki"><pre class="code"><span class="keyword">example</span>\nsecond line</pre></div>',
    {
      runScripts: 'outside-only',
    },
  );
  dom.window.eval(script);
  await new Promise((resolve) =>
    dom.window.document.addEventListener('DOMContentLoaded', resolve),
  );
  const code = dom.window.document.querySelector('pre');
  const button = dom.window.document.createElement('button');
  button.className = 'code-copy-btn';
  button.textContent = 'Copy';
  code.append(button);
  await Promise.resolve();
  const content = code.querySelector(':scope > .code-copy-content');
  assert.equal(content.textContent, 'example\nsecond line');
  assert.equal(content.querySelector('.keyword').textContent, 'example');
  assert.equal(button.parentElement, code);
  assert.equal(button.dataset.iconAction, 'copy');
  assert.equal(button.title, 'Copy');
  assert.equal(button.getAttribute('aria-live'), 'polite');
  button.textContent = 'Copied!';
  await Promise.resolve();
  assert.equal(button.dataset.iconAction, 'feedback');
  assert.equal(button.title, 'Copied!');
  button.textContent = 'Copy';
  await Promise.resolve();
  assert.equal(button.dataset.iconAction, 'copy');
  dom.window.close();
});

test('includes the section edit action in its tooltip', async () => {
  const dom = new JSDOM(
    '<div class="dokuwiki"><div class="secedit"><button title="Example">Edit</button></div></div>',
    { runScripts: 'outside-only' },
  );
  dom.window.eval(script);
  await new Promise((resolve) =>
    dom.window.document.addEventListener('DOMContentLoaded', resolve),
  );
  assert.equal(
    dom.window.document.querySelector('button').title,
    'Edit: Example',
  );
  dom.window.close();
});

test('maps DokuWiki toolbar icons to locally bundled SVGs', () => {
  const css = readFileSync(
    new URL('../css/zenlike.css', import.meta.url),
    'utf8',
  );
  const expected = {
    'bold.png': 'bold.svg',
    'italic.png': 'italic.svg',
    'underline.png': 'underline.svg',
    'mono.png': 'code-xml.svg',
    'strike.png': 'strikethrough.svg',
    'hequal.png': 'heading.svg',
    'hminus.png': 'heading.svg',
    'hplus.png': 'heading.svg',
    'h.png': 'heading.svg',
    'h1.png': 'heading-1.svg',
    'h2.png': 'heading-2.svg',
    'h3.png': 'heading-3.svg',
    'h4.png': 'heading-4.svg',
    'h5.png': 'heading-5.svg',
    'link.png': 'link.svg',
    'linkextern.png': 'external-link.svg',
    'ol.png': 'list-ordered.svg',
    'ul.png': 'list.svg',
    'hr.png': 'minus.svg',
    'image.png': 'image.svg',
    'smiley.png': 'smile.svg',
    'chars.png': 'omega.svg',
    'sig.png': 'signature.svg',
  };
  const actual = {};
  for (const rule of css.matchAll(
    /([^{}]+)\{\s*content:\s*url\('images\/toolbar\/([^']+\.svg)'\);\s*\}/g,
  )) {
    for (const selector of rule[1].matchAll(
      /img\[src\$='\/lib\/images\/toolbar\/([^']+)'\]/g,
    )) {
      actual[selector[1]] = rule[2];
    }
  }
  assert.deepEqual(actual, expected);
  for (const icon of new Set([
    ...Object.values(expected),
    'equal.svg',
    'plus.svg',
  ])) {
    assert.match(
      readFileSync(
        new URL(`../images/toolbar/${icon}`, import.meta.url),
        'utf8',
      ),
      /<svg\b/,
      icon,
    );
  }
});

function renderHeader(conf = {}) {
  const php = String.raw`
    class Item {
      public function __construct(private $type) {}
      public function getType() { return $this->type; }
      public function asHtmlLink($prefix) { return '<a href="#' . $this->type . '">' . $this->type . '</a>'; }
    }
    $conf = ['title' => 'Wiki', 'tagline' => '', 'breadcrumbs' => false, 'youarehere' => false];
    $lang = ['tools' => 'Tools', 'btn_search' => 'Search', 'skip_to_content' => 'Skip'];
    $options = json_decode($argv[2], true) + ['menuid' => 'menu'];
    function tpl_getConf($key) { global $options; return $options[$key] ?? ''; }
    function tpl_getLang($key) { return ['main_navigation' => 'Menu', 'appearance' => 'Appearance', 'theme_system' => 'System', 'theme_light' => 'Light', 'theme_dark' => 'Dark'][$key] ?? ''; }
    function _tpl_header_picture() { echo '<div id="headerpic"></div>'; }
    function _tpl_tool_menus() {
      return [
        ['id' => 'dokuwiki__pagetools', 'label' => 'Page Tools', 'items' => [new Item('edit'), new Item('revert')]],
        ['id' => 'zenlike__sitetools', 'label' => 'Site Tools', 'items' => [new Item('recent')]],
      ];
    }
    function hsc($value) { return htmlspecialchars($value, ENT_QUOTES, 'UTF-8'); }
    function tpl_searchform() { echo '<form id="dw__search"></form>'; }
    function _tpl_navigation() { echo '<ul><li><a href="#custom">Custom navigation</a></li></ul>'; }
    include $argv[1];
  `;
  return execFileSync(
    'php',
    [
      '-r',
      php,
      new URL('../header.html', import.meta.url).pathname,
      JSON.stringify(conf),
    ],
    { encoding: 'utf8' },
  );
}

test('styles the focused skip link for both appearance modes', () => {
  const main = readFileSync(new URL('../main.php', import.meta.url), 'utf8');
  assert.match(main, /<a href="#dokuwiki__content">/);
  assert.ok(main.indexOf('class="a11y skip"') < main.indexOf('html_msgarea()'));
  assert.match(main, /<main id="dokuwiki__content" tabindex="-1">/);
  const css = readFileSync(
    new URL('../css/zenlike.css', import.meta.url),
    'utf8',
  );
  const list = css.match(
    /#dokuwiki__site ul\.a11y\.skip:focus-within\s*\{([^}]+)\}/,
  )[1];
  assert.match(list, /list-style:\s*none/);
  assert.match(list, /background:\s*var\(--zenlike-page,\s*__background__\)/);
  assert.match(css, /color:\s*var\(--zenlike-text,\s*__text__\)/);
  assert.match(css, /#dokuwiki__site ul\.a11y\.skip a:focus-visible/);
});

test('renders navigation, tools and theme options in their final locations', () => {
  const html = renderHeader();
  const dom = new JSDOM(html);
  const { document } = dom.window;
  const header = document.getElementById('zenlikeheader');
  const toggle = document.getElementById('toggle_sitemenu');
  const tools = document.getElementById('zenlike__tools');

  assert.equal(toggle.hasAttribute('hidden'), false);
  assert.equal(toggle.getAttribute('aria-expanded'), 'false');
  assert.equal(toggle.getAttribute('aria-controls'), 'zenlike__menucontent');
  assert.deepEqual(
    [...toggle.querySelectorAll('.a11y')].map((label) => label.textContent),
    ['Menu', 'Tools'],
  );
  assert.equal(
    header.querySelector('#header-tools > #search > form').id,
    'dw__search',
  );
  assert.ok(header.querySelector('#menu #custommenu a[href="#custom"]'));
  assert.equal(tools.parentElement.id, 'zenlike__menucontent');
  assert.deepEqual(
    [...tools.querySelectorAll('nav')].map((nav) => [
      nav.id,
      nav.getAttribute('aria-label'),
      [...nav.querySelectorAll('li')].map((item) => item.className),
    ]),
    [
      ['dokuwiki__pagetools', 'Page Tools', ['action edit', 'action revert']],
      ['zenlike__sitetools', 'Site Tools', ['action recent']],
    ],
  );
  const theme = document.querySelector('fieldset#zenlike-theme');
  assert.equal(theme.querySelector('legend').textContent.trim(), 'Appearance');
  assert.deepEqual(
    [...theme.querySelectorAll('input[type="radio"]')].map((radio) => [
      radio.name,
      radio.value,
      radio.closest('label').querySelector('.a11y').textContent.trim(),
      radio.closest('label').title,
      radio.checked,
    ]),
    [
      ['zenlike-theme', 'system', 'System', 'System', true],
      ['zenlike-theme', 'light', 'Light', 'Light', false],
      ['zenlike-theme', 'dark', 'Dark', 'Dark', false],
    ],
  );
  assert.equal(document.querySelector('[hidden]'), null);
  dom.window.close();
});

function headerPicture(conf) {
  const php = String.raw`
    define('DOKU_INC', '/');
    function tpl_getConf($key) { global $options; return $options[$key] ?? ''; }
    function hsc($value) { return htmlspecialchars($value, ENT_QUOTES, 'UTF-8'); }
    $options = json_decode($argv[2], true);
    require $argv[1];
    _tpl_header_picture();
  `;
  const html = execFileSync(
    'php',
    [
      '-r',
      php,
      new URL('../tpl_functions.php', import.meta.url).pathname,
      JSON.stringify({ showHeaderPicture: '1', ...conf }),
    ],
    { encoding: 'utf8' },
  );
  return new JSDOM(html).window.document.getElementById('headerpic');
}

test('renders the header picture only when it is enabled', () => {
  assert.equal(headerPicture({ showHeaderPicture: '0' }), null);
  assert.equal(headerPicture({ showHeaderPicture: '' }), null);
  assert.ok(headerPicture());
});

test('uses the bundled header picture unless a URL is configured', () => {
  assert.equal(headerPicture().hasAttribute('style'), false);
  assert.equal(
    headerPicture({ headerPicture: '  \n' }).hasAttribute('style'),
    false,
  );
  assert.equal(
    headerPicture({
      headerPicture: ' https://example.com/header.jpg ',
    }).getAttribute('style'),
    'background-image: url("https://example.com/header.jpg")',
  );
});

test('keeps a configured header picture URL inside its CSS string', () => {
  assert.equal(
    headerPicture({
      headerPicture: 'x");background:red;}body{y:url("',
    }).getAttribute('style'),
    'background-image: url("x\\");background:red;}body{y:url(\\"")',
  );
  assert.equal(
    headerPicture({ headerPicture: 'a\\b\nc.jpg' }).getAttribute('style'),
    'background-image: url("a\\\\bc.jpg")',
  );
});

function pageBackground(conf) {
  const php = String.raw`
    define('DOKU_INC', '/');
    define('DOKU_BASE', '/wiki/');
    function tpl_getConf($key) { global $options; return $options[$key] ?? ''; }
    function hsc($value) { return htmlspecialchars($value, ENT_QUOTES, 'UTF-8'); }
    $options = json_decode($argv[2], true);
    require $argv[1];
    echo '<html' . _tpl_page_background_attrs() . '></html>';
  `;
  const html = execFileSync(
    'php',
    [
      '-r',
      php,
      new URL('../tpl_functions.php', import.meta.url).pathname,
      JSON.stringify(conf),
    ],
    { encoding: 'utf8' },
  );
  const root = new JSDOM(html).window.document.documentElement;
  return {
    bg: root.getAttribute('data-page-bg'),
    size: root.getAttribute('data-page-size'),
    style: root.getAttribute('style'),
    attributes: root.attributes.length,
  };
}

test('keeps the bundled texture unless another page background is chosen', () => {
  for (const conf of [
    {},
    { pageBackground: 'texture', pageBackgroundImage: '/bg.jpg' },
    { pageBackground: 'image', pageBackgroundImage: '  ' },
    { pageBackground: 'unknown', pageBackgroundImage: '/bg.jpg' },
  ]) {
    assert.equal(pageBackground(conf).attributes, 0, JSON.stringify(conf));
  }
});

test('uses the styled color as page background without an image', () => {
  assert.deepEqual(
    pageBackground({ pageBackground: 'color', pageBackgroundImage: '/bg.jpg' }),
    { bg: 'color', size: null, style: null, attributes: 1 },
  );
});

test('fills the page background with a custom image or tiles it', () => {
  const image = 'https://example.com/bg.jpg';
  assert.deepEqual(
    pageBackground({ pageBackground: 'image', pageBackgroundImage: image }),
    {
      bg: 'image',
      size: null,
      style: `--zenlike-page-image: url("${image}")`,
      attributes: 2,
    },
  );
  assert.equal(
    pageBackground({
      pageBackground: 'image',
      pageBackgroundImage: image,
      pageBackgroundSize: 'tile',
    }).size,
    'tile',
  );
});

test('resolves relative page background URLs against the wiki base', () => {
  const style = (url) =>
    pageBackground({ pageBackground: 'image', pageBackgroundImage: url }).style;

  assert.equal(
    style('images/bg.jpg'),
    '--zenlike-page-image: url("/wiki/images/bg.jpg")',
  );
  assert.equal(
    style('/media/bg.jpg'),
    '--zenlike-page-image: url("/media/bg.jpg")',
  );
  assert.equal(
    style('//cdn.example.com/bg.jpg'),
    '--zenlike-page-image: url("//cdn.example.com/bg.jpg")',
  );
  assert.equal(
    style('data:image/gif;base64,R0lGOD'),
    '--zenlike-page-image: url("data:image/gif;base64,R0lGOD")',
  );
});

test('keeps a page background URL inside its CSS string', () => {
  assert.equal(
    pageBackground({
      pageBackground: 'image',
      pageBackgroundImage: '/x");}body{y:url("',
    }).style,
    '--zenlike-page-image: url("/x\\");}body{y:url(\\"")',
  );
});

function toolMenus({
  id = 'wiki:welcome',
  user = '',
  hideTools = false,
  useacl = true,
} = {}) {
  const php = String.raw`
    namespace dokuwiki\Menu\Item {
      abstract class AbstractItem {
        public const CTX_ALL = 3;
        protected $type = '';
        protected $id = '';
        protected $params = [];
        protected $label = '';
        protected $svg = '';
        protected $nofollow = true;
        public function __construct() { global $ID; $this->id = $ID; $this->params['do'] = $this->type; }
        public function getType() { return $this->type; }
        public function describe() { return [$this->type, $this->id, $this->label, basename($this->svg), $this->params, $this->nofollow]; }
      }
      class Core extends AbstractItem {
        public function __construct($type, public $context) { $this->type = $type; }
      }
    }
    namespace dokuwiki\Menu {
      use dokuwiki\Menu\Item\Core;
      class PageMenu { public function __construct(private $context) {} public function getItems() { return [new Core('edit', $this->context), new Core('top', $this->context)]; } }
      class SiteMenu { public function __construct(private $context) {} public function getItems() { return [new Core('recent', $this->context)]; } }
      class UserMenu { public function __construct(private $context) {} public function getItems() { return [new Core('login', $this->context)]; } }
    }
    namespace dokuwiki\File {
      class PageResolver {
        public function __construct($context) {}
        public function resolveId($id) { return str_ends_with($id, ':') ? $id . 'start' : $id; }
      }
    }
    namespace {
      define('DOKU_INC', '/doku/');
      [$file, $options] = [$argv[1], json_decode($argv[2], true)];
      $ID = $options['id'];
      $conf = ['useacl' => $options['useacl']];
      $lang = ['page_tools' => 'Page Tools', 'site_tools' => 'Site Tools', 'user_tools' => 'User Tools'];
      if ($options['user']) $_SERVER['REMOTE_USER'] = $options['user'];
      function tpl_getConf($key) {
        global $options;
        return ['discussionPage' => 'discussion:@ID@', 'userPage' => 'user:@USER@:', 'hideTools' => $options['hideTools']][$key];
      }
      function tpl_getLang($key) { return 'lang:' . $key; }
      require $file;
      $menus = [];
      foreach (_tpl_tool_menus() as $menu) {
        $menus[$menu['id']] = [$menu['label'], array_map(fn($item) => $item->describe(), $menu['items'])];
      }
      echo json_encode($menus);
    }
  `;
  return JSON.parse(
    execFileSync(
      'php',
      [
        '-r',
        php,
        new URL('../tpl_functions.php', import.meta.url).pathname,
        JSON.stringify({ id, user, hideTools, useacl }),
      ],
      { encoding: 'utf8' },
    ),
  );
}

test('collects page, site and user tools with discussion and user page links', () => {
  const discussion = [
    'discussion',
    'discussion:wiki:welcome',
    'lang:discussion',
    'discussion.svg',
    [],
    false,
  ];

  assert.deepEqual(toolMenus(), {
    dokuwiki__pagetools: [
      'Page Tools',
      [['edit', '', '', '', [], true], discussion],
    ],
    zenlike__sitetools: ['Site Tools', [['recent', '', '', '', [], true]]],
    zenlike__usertools: ['User Tools', [['login', '', '', '', [], true]]],
  });
  assert.deepEqual(toolMenus({ user: 'demo' }).zenlike__usertools[1], [
    ['login', '', '', '', [], true],
    ['userpage', 'user:demo:start', 'lang:userpage', 'user.svg', [], false],
  ]);
  assert.deepEqual(
    toolMenus({ id: 'discussion:wiki:welcome' }).dokuwiki__pagetools[1][1],
    [
      'discussion',
      'wiki:welcome',
      'lang:back_to_article',
      '12-back_arrow-left.svg',
      [],
      false,
    ],
  );
  assert.deepEqual(Object.keys(toolMenus({ hideTools: true })), [
    'zenlike__sitetools',
  ]);
  assert.deepEqual(Object.keys(toolMenus({ hideTools: true, user: 'demo' })), [
    'dokuwiki__pagetools',
    'zenlike__sitetools',
    'zenlike__usertools',
  ]);
  assert.deepEqual(Object.keys(toolMenus({ useacl: false })), [
    'dokuwiki__pagetools',
    'zenlike__sitetools',
  ]);
});

test('versions only the DokuWiki JavaScript bundle with the template script hash', () => {
  const php = String.raw`
    define('DOKU_INC', '/');
    define('DOKU_BASE', '/wiki/');
    class Handler {
      public $callback;
      public function register_hook($event, $phase, $object, $callback) { $this->callback = $callback; }
    }
    $EVENT_HANDLER = new Handler();
    function tpl_metaheaders() {
      global $EVENT_HANDLER;
      $event = (object) ['data' => ['script' => [
        ['src' => '/wiki/lib/exe/js.php?t=zenlikeng&tseed=123'],
        ['src' => '/wiki/lib/exe/jquery.php?tseed=123'],
        ['_data' => 'inline']
      ]]];
      ($EVENT_HANDLER->callback)($event);
      echo json_encode($event->data['script']);
    }
    require $argv[1];
    _tpl_metaheaders();
  `;
  const result = JSON.parse(
    execFileSync(
      'php',
      ['-r', php, new URL('../tpl_functions.php', import.meta.url).pathname],
      { encoding: 'utf8' },
    ),
  );
  const version = createHash('sha256').update(script).digest('hex');
  assert.equal(
    result[0].src,
    `/wiki/lib/exe/js.php?t=zenlikeng&tseed=123&zenlike=${version}`,
  );
  assert.equal(result[1].src, '/wiki/lib/exe/jquery.php?tseed=123');
  assert.equal(result[2]._data, 'inline');
});

test('sets the theme before first paint on every page type', () => {
  const functions = readFileSync(
    new URL('../tpl_functions.php', import.meta.url),
    'utf8',
  );
  const initialScript = functions.match(/<script>([\s\S]*?)<\/script>/)[1];

  for (const file of ['main.php', 'mediamanager.php', 'detail.php']) {
    const template = readFileSync(
      new URL(`../${file}`, import.meta.url),
      'utf8',
    );
    assert.match(template, /_tpl_init_theme\(\)/, file);
  }

  for (const [preference, systemDark, expected] of [
    ['dark', false, 'dark'],
    ['light', true, 'light'],
    ['system', true, 'dark'],
    ['system', false, 'light'],
    [null, true, 'dark'],
  ]) {
    const dom = new JSDOM('<!doctype html><html class="no-js"></html>', {
      runScripts: 'outside-only',
      url: 'https://example.test/',
    });
    if (preference)
      dom.window.localStorage.setItem('zenlike-theme', preference);
    dom.window.matchMedia = () => ({ matches: systemDark });
    dom.window.eval(initialScript);

    assert.equal(dom.window.document.documentElement.dataset.theme, expected);
    assert.equal(dom.window.document.documentElement.className, 'js');
    dom.window.close();
  }
});

async function createPage(
  initiallyMobile = true,
  systemDark = false,
  savedTheme = null,
  initialDiffMode = 'sidebyside',
  pageUrl = 'https://example.test/',
  menuMarkup = '<a href="#page">Page</a>',
) {
  const dom = new JSDOM(
    `<!doctype html>
    <html><body>
      <header id="zenlikeheader">
        <div class="headings">
          <button id="toggle_sitemenu" aria-controls="zenlike__menucontent" aria-expanded="false"></button>
          <div id="header-tools"><div id="search"><form><input class="edit" placeholder="Search"><button type="submit">Search</button></form></div></div>
        </div>
        <div id="menu">
          <div id="zenlike__menucontent">
            <nav id="zenlike__navigation"><div id="custommenu">${menuMarkup}</div></nav>
            <div id="zenlike__tools">
              <nav id="dokuwiki__pagetools"><ul><li class="action edit"><a href="#edit">Edit this page</a></li></ul></nav>
              <nav id="zenlike__sitetools"><ul><li class="action recent"><a href="#recent">Recent Changes</a></li></ul></nav>
              <fieldset id="zenlike-theme" class="zenlike-appearance"><legend>Appearance</legend><label><input type="radio" name="zenlike-theme" value="system" checked>System</label><label><input type="radio" name="zenlike-theme" value="light">Light</label><label><input type="radio" name="zenlike-theme" value="dark">Dark</label></fieldset>
            </div>
          </div>
        </div>
      </header>
      <button id="toggle_sidebar" aria-controls="dokuwiki__aside" aria-expanded="false">Sidebar</button>
      <nav id="dokuwiki__aside"><a href="#sidebar">Sidebar link</a></nav>
      <div id="dokuwiki__site"></div>
      <main id="dokuwiki__content"><div class="page"></div><nav id="zenlike__back-to-top" hidden><ul><li class="action top"><a href="#dokuwiki__top">Back to top</a></li></ul></nav></main>
      <div class="diffoptions">
        <form>
          <select name="difftype">
            <option value="sidebyside" ${initialDiffMode === 'sidebyside' ? 'selected' : ''}>Side by Side</option>
            <option value="inline" ${initialDiffMode === 'inline' ? 'selected' : ''}>Inline</option>
          </select>
          <button type="submit">Go</button>
        </form>
      </div>
    </body></html>`,
    { runScripts: 'outside-only', url: pageUrl },
  );
  const { document } = dom.window;
  const initialMarkup = document.body.innerHTML;
  let contentHeight = 0;
  const resizeObservers = [];
  Object.defineProperty(
    document.querySelector('#dokuwiki__content .page'),
    'offsetHeight',
    {
      get: () => contentHeight,
    },
  );
  dom.window.ResizeObserver = class {
    constructor(callback) {
      resizeObservers.push(callback);
    }
    observe() {}
  };
  if (savedTheme) dom.window.localStorage.setItem('zenlike-theme', savedTheme);
  let diffSubmissions = 0;
  const diffForm = document.querySelector('.diffoptions form');
  diffForm.requestSubmit = () => {
    diffSubmissions += 1;
    diffForm.dispatchEvent(
      new dom.window.Event('submit', { bubbles: true, cancelable: true }),
    );
  };
  let matches = initiallyMobile;
  const listeners = new Set();
  let systemMatches = systemDark;
  const systemListeners = new Set();
  const mediaQuery = {
    get matches() {
      return matches;
    },
    addEventListener(type, listener) {
      if (type === 'change') listeners.add(listener);
    },
    addListener(listener) {
      listeners.add(listener);
    },
  };
  const systemMediaQuery = {
    get matches() {
      return systemMatches;
    },
    addEventListener(type, listener) {
      if (type === 'change') systemListeners.add(listener);
    },
    addListener(listener) {
      systemListeners.add(listener);
    },
  };
  dom.window.matchMedia = (query) =>
    query.includes('prefers-color-scheme') ? systemMediaQuery : mediaQuery;

  const ready =
    document.readyState === 'loading'
      ? new Promise((resolve) => {
          document.addEventListener('DOMContentLoaded', resolve, {
            once: true,
          });
        })
      : Promise.resolve();

  dom.window.eval(script);
  await ready;

  return {
    dom,
    document,
    initialMarkup,
    getDiffSubmissions: () => diffSubmissions,
    setContentHeight(height) {
      contentHeight = height;
      for (const callback of resizeObservers) callback();
    },
    setViewportHeight(height) {
      dom.window.innerHeight = height;
      dom.window.dispatchEvent(new dom.window.Event('resize'));
    },
    setScrollY(position) {
      dom.window.scrollY = position;
      dom.window.dispatchEvent(new dom.window.Event('scroll'));
    },
    setMobile(value) {
      matches = value;
      for (const listener of listeners) listener();
    },
    setSystemDark(value) {
      systemMatches = value;
      for (const listener of systemListeners) listener();
    },
  };
}

test('enhances linked and text menu parents with accessible dropdowns', async () => {
  const markup = `<ul>
    <li><div class="li"><span class="curid"><a href="#parent"><strong>Explore</strong></a></span></div><ul>
      <li><div class="li"><a href="#child">Child</a></div></li>
      <li><div class="li">More</div><ul><li><div class="li"><a href="#nested">Nested</a></div></li></ul></li>
    </ul></li>
    <li><div class="li">Other</div><ul><li><div class="li"><a href="#other">Other child</a></div></li></ul></li>
  </ul>`;
  const { dom, document, initialMarkup } = await createPage(
    false,
    false,
    null,
    'sidebyside',
    'https://example.test/',
    markup,
  );
  assert.match(initialMarkup, /href="#child"/);
  assert.match(initialMarkup, /href="#parent"/);
  assert.doesNotMatch(initialMarkup, /zenlike-submenu-button/);
  const buttons = [...document.querySelectorAll('.zenlike-submenu-button')];
  const lists = buttons.map((button) =>
    document.getElementById(button.getAttribute('aria-controls')),
  );
  assert.equal(buttons.length, 3);
  assert.equal(
    document.querySelector('a[href="#parent"]').textContent,
    'Explore',
  );
  assert.equal(buttons[0].textContent.trim(), 'Explore');
  assert.equal(buttons[0].querySelector('a'), null);
  assert.equal(buttons[0].querySelector('strong').textContent, 'Explore');
  assert.equal(
    lists[0].firstElementChild.querySelector('a').getAttribute('href'),
    '#parent',
  );
  assert.ok(lists[0].firstElementChild.querySelector('.curid a'));
  assert.equal(buttons[1].textContent.trim(), 'More');
  assert.ok(lists.every((list) => list.hidden));
  buttons[0].click();
  assert.equal(buttons[0].getAttribute('aria-expanded'), 'true');
  assert.equal(lists[0].hidden, false);
  buttons[1].click();
  assert.equal(lists[1].hidden, false);
  buttons[1].dispatchEvent(
    new dom.window.KeyboardEvent('keydown', { key: 'Escape', bubbles: true }),
  );
  assert.equal(lists[1].hidden, true);
  assert.equal(document.activeElement, buttons[1]);
  assert.equal(lists[0].hidden, false);
  buttons[2].click();
  assert.equal(lists[0].hidden, true);
  assert.equal(lists[2].hidden, false);
  document.body.click();
  assert.equal(lists[2].hidden, true);
  buttons[0].click();
  dom.window.dispatchEvent(new dom.window.Event('resize'));
  assert.equal(lists[0].hidden, true);
  dom.window.close();
});

test('shows back to top after scrolling on long pages', async () => {
  const { document, dom, setContentHeight, setViewportHeight, setScrollY } =
    await createPage();
  const backToTop = document.getElementById('zenlike__back-to-top');
  setViewportHeight(800);
  setContentHeight(1200);
  setScrollY(401);
  assert.equal(backToTop.hidden, true);
  setContentHeight(1201);
  assert.equal(backToTop.hidden, false);
  setScrollY(400);
  assert.equal(backToTop.hidden, true);
  setScrollY(401);
  assert.equal(backToTop.hidden, false);
  setViewportHeight(900);
  assert.equal(backToTop.hidden, true);
  setScrollY(451);
  setContentHeight(1351);
  assert.equal(backToTop.hidden, false);
  const link = backToTop.querySelector('a');
  link.focus();
  setScrollY(0);
  assert.equal(backToTop.hidden, false);
  link.blur();
  assert.equal(backToTop.hidden, true);
  dom.window.close();
});

test('places back to top outside the site only when there is room', async () => {
  const { document, dom, setContentHeight, setScrollY } = await createPage();
  const site = document.getElementById('dokuwiki__site');
  const backToTop = document.getElementById('zenlike__back-to-top');
  dom.window.innerWidth = 1000;
  setContentHeight(2000);
  setScrollY(500);
  site.getBoundingClientRect = () => ({ left: 63, right: 937 });
  dom.window.dispatchEvent(new dom.window.Event('resize'));
  assert.equal(backToTop.classList.contains('is-outside'), false);
  site.getBoundingClientRect = () => ({ left: 64, right: 936 });
  dom.window.dispatchEvent(new dom.window.Event('resize'));
  assert.equal(backToTop.classList.contains('is-outside'), true);
  document.documentElement.dir = 'rtl';
  site.getBoundingClientRect = () => ({ left: 63, right: 900 });
  dom.window.dispatchEvent(new dom.window.Event('resize'));
  assert.equal(backToTop.classList.contains('is-outside'), false);
  site.getBoundingClientRect = () => ({ left: 64, right: 900 });
  dom.window.dispatchEvent(new dom.window.Event('resize'));
  assert.equal(backToTop.classList.contains('is-outside'), true);
  let measurements = 0;
  site.getBoundingClientRect = () => {
    measurements += 1;
    return { left: 64, right: 900 };
  };
  setScrollY(600);
  setScrollY(700);
  assert.equal(measurements, 0);
  dom.window.close();
});

test('renders back to top independently of hidden tools', () => {
  const php = String.raw`
    namespace dokuwiki\Menu {
      class PageMenu {
        public function getItems() { global $options; return $options['top'] ? [new Top()] : []; }
      }
      class Top {
        public function getType() { return 'top'; }
        public function asHtmlLink($prefix) { return '<a href="#dokuwiki__top">Back to top</a>'; }
      }
    }
    namespace {
      define('DOKU_INC', '/');
      define('DOKU_BASE', '/');
      $options = json_decode($argv[2], true);
      $conf = ['sidebar' => 'sidebar', 'lang' => 'en', 'title' => 'Wiki'];
      $lang = ['direction' => 'ltr', 'skip_to_content' => 'Skip', 'page_tools' => 'Page Tools'];
      $ACT = 'show';
      if ($options['user']) $_SERVER['REMOTE_USER'] = $options['user'];
      $EVENT_HANDLER = new class { public function register_hook(...$args) {} };
      function tpl_getConf($key) { global $options; return $options[$key] ?? ''; }
      function tpl_getLang($key) { return $key; }
      function page_findnearest($id) { return false; }
      function hsc($value) { return htmlspecialchars($value, ENT_QUOTES, 'UTF-8'); }
      function tpl_pagetitle() {}
      function tpl_metaheaders() {}
      function tpl_favicon($icons) { return ''; }
      function tpl_includeFile($file) {}
      function tpl_classes() { return 'dokuwiki'; }
      function html_msgarea() {}
      function tpl_flush() {}
      function tpl_content() {}
      function tpl_pageinfo() {}
      function tpl_license(...$args) {}
      function tpl_indexerWebBug() {}
      include $argv[1];
    }
  `;
  const render = (options) =>
    new JSDOM(
      execFileSync(
        'php',
        [
          '-r',
          php,
          new URL('../main.php', import.meta.url).pathname,
          JSON.stringify({ hideTools: true, user: '', top: true, ...options }),
        ],
        { encoding: 'utf8' },
      ),
    ).window.document;

  for (const options of [
    { hideTools: false },
    { hideTools: true },
    { hideTools: true, user: 'demo' },
  ]) {
    assert.ok(
      render(options).querySelector(
        '#zenlike__back-to-top a[href="#dokuwiki__top"]',
      ),
    );
  }
  assert.equal(
    render({ top: false }).getElementById('zenlike__back-to-top'),
    null,
  );
});

test('leaves the server-rendered markup unchanged on initialization', async () => {
  for (const mobile of [true, false]) {
    const { document, dom, initialMarkup } = await createPage(mobile);
    assert.equal(document.body.innerHTML, initialMarkup);
    dom.window.close();
  }
});

test('uses inline diffs on mobile and side-by-side diffs on desktop', async () => {
  const mobilePage = await createPage();
  assert.equal(
    mobilePage.document.querySelector('[name="difftype"]').value,
    'inline',
  );
  assert.equal(mobilePage.getDiffSubmissions(), 1);
  mobilePage.setMobile(false);
  assert.equal(
    mobilePage.document.querySelector('[name="difftype"]').value,
    'sidebyside',
  );
  assert.equal(mobilePage.getDiffSubmissions(), 2);
  mobilePage.dom.window.close();

  const desktopPage = await createPage(false);
  assert.equal(
    desktopPage.document.querySelector('[name="difftype"]').value,
    'sidebyside',
  );
  assert.equal(desktopPage.getDiffSubmissions(), 0);
  desktopPage.dom.window.close();

  const inlineDesktopPage = await createPage(false, false, null, 'inline');
  assert.equal(
    inlineDesktopPage.document.querySelector('[name="difftype"]').value,
    'inline',
  );
  assert.equal(inlineDesktopPage.getDiffSubmissions(), 0);
  inlineDesktopPage.dom.window.close();
});

test('keeps an explicit mobile diff selection', async () => {
  const { document, dom, getDiffSubmissions } = await createPage(
    true,
    false,
    null,
    'sidebyside',
    'https://example.test/?difftype=sidebyside',
  );

  assert.equal(document.querySelector('[name="difftype"]').value, 'sidebyside');
  assert.equal(getDiffSubmissions(), 0);

  dom.window.close();
});

test('keeps a manual diff selection when the viewport changes', async () => {
  const { document, dom, getDiffSubmissions, setMobile } = await createPage();
  const diffType = document.querySelector('[name="difftype"]');

  diffType.value = 'sidebyside';
  diffType.dispatchEvent(new dom.window.Event('change', { bubbles: true }));
  setMobile(false);
  setMobile(true);

  assert.equal(diffType.value, 'sidebyside');
  assert.equal(getDiffSubmissions(), 1);
  dom.window.close();
});

test('toggles the sidebar state and collapses it on Escape on mobile', async () => {
  const { document, dom } = await createPage();
  const toggle = document.getElementById('toggle_sidebar');
  const escape = () =>
    document.dispatchEvent(
      new dom.window.KeyboardEvent('keydown', { key: 'Escape' }),
    );

  toggle.click();
  assert.equal(toggle.getAttribute('aria-expanded'), 'true');

  escape();
  assert.equal(toggle.getAttribute('aria-expanded'), 'false');
  assert.equal(document.activeElement, toggle);

  toggle.click();
  toggle.click();
  assert.equal(toggle.getAttribute('aria-expanded'), 'false');
  dom.window.close();
});

test('ignores Escape for the always visible desktop sidebar', async () => {
  const { document, dom } = await createPage(false);
  const toggle = document.getElementById('toggle_sidebar');
  toggle.setAttribute('aria-expanded', 'true');

  document.dispatchEvent(
    new dom.window.KeyboardEvent('keydown', { key: 'Escape' }),
  );

  assert.equal(toggle.getAttribute('aria-expanded'), 'true');
  dom.window.close();
});

test('follows system appearance and stores explicit theme choices', async () => {
  const { document, dom, setSystemDark } = await createPage(false, true);
  const root = document.documentElement;
  const theme = (value) =>
    document.querySelector(`[name="zenlike-theme"][value="${value}"]`);

  assert.equal(root.getAttribute('data-theme'), 'dark');
  assert.equal(theme('system').checked, true);

  theme('light').click();
  assert.equal(root.getAttribute('data-theme'), 'light');
  assert.equal(dom.window.localStorage.getItem('zenlike-theme'), 'light');

  theme('dark').click();
  assert.equal(root.getAttribute('data-theme'), 'dark');
  assert.equal(dom.window.localStorage.getItem('zenlike-theme'), 'dark');
  assert.equal(theme('dark').checked, true);
  setSystemDark(false);
  assert.equal(root.getAttribute('data-theme'), 'dark');

  theme('system').click();
  assert.equal(root.getAttribute('data-theme'), 'light');
  assert.equal(dom.window.localStorage.getItem('zenlike-theme'), 'system');
  setSystemDark(true);
  assert.equal(root.getAttribute('data-theme'), 'dark');

  dom.window.close();
});

test('restores a saved theme preference and ignores unknown values', async () => {
  const saved = await createPage(false, false, 'dark');
  assert.equal(saved.document.documentElement.dataset.theme, 'dark');
  assert.equal(
    saved.document.querySelector('[name="zenlike-theme"]:checked').value,
    'dark',
  );
  saved.dom.window.close();

  const unknown = await createPage(false, true, 'sepia');
  assert.equal(unknown.document.documentElement.dataset.theme, 'dark');
  assert.equal(
    unknown.document.querySelector('[name="zenlike-theme"]:checked').value,
    'system',
  );
  unknown.dom.window.close();
});

test('keeps the styling popup in sync with the appearance preference', async () => {
  const dom = new JSDOM(
    '<!doctype html><html><body class="dokuwiki"><div id="plugin__styling" class="ispopup page"></div></body></html>',
    { runScripts: 'outside-only', url: 'https://example.test/' },
  );
  let systemDark = false;
  let onSystemChange;
  dom.window.matchMedia = () => ({
    get matches() {
      return systemDark;
    },
    addEventListener(type, listener) {
      if (type === 'change') onSystemChange = listener;
    },
  });
  dom.window.localStorage.setItem('zenlike-theme', 'dark');
  const ready = new Promise((resolve) =>
    dom.window.document.addEventListener('DOMContentLoaded', resolve, {
      once: true,
    }),
  );
  dom.window.eval(script);
  await ready;

  const root = dom.window.document.documentElement;
  assert.equal(root.dataset.theme, 'dark');
  dom.window.dispatchEvent(
    new dom.window.StorageEvent('storage', {
      key: 'zenlike-theme',
      newValue: 'system',
    }),
  );
  assert.equal(root.dataset.theme, 'light');
  systemDark = true;
  onSystemChange();
  assert.equal(root.dataset.theme, 'dark');
  dom.window.close();
});

for (const mobile of [true, false]) {
  const viewport = mobile ? 'mobile' : 'desktop';

  test(`opens and closes the ${viewport} menu with synchronized state`, async () => {
    const { document, dom } = await createPage(mobile);
    const header = document.getElementById('zenlikeheader');
    const toggle = document.getElementById('toggle_sitemenu');

    toggle.click();
    assert.equal(toggle.getAttribute('aria-expanded'), 'true');
    assert.equal(header.classList.contains('menu-open'), true);

    toggle.click();
    assert.equal(toggle.getAttribute('aria-expanded'), 'false');
    assert.equal(header.classList.contains('menu-open'), false);
    dom.window.close();
  });

  test(`closes the ${viewport} menu on Escape and restores focus`, async () => {
    const { document, dom } = await createPage(mobile);
    const toggle = document.getElementById('toggle_sitemenu');
    toggle.click();
    document.querySelector('[name="zenlike-theme"]:checked').focus();

    document.dispatchEvent(
      new dom.window.KeyboardEvent('keydown', { key: 'Escape' }),
    );

    assert.equal(toggle.getAttribute('aria-expanded'), 'false');
    assert.equal(document.activeElement, toggle);
    dom.window.close();
  });

  test(`closes the ${viewport} menu after following a link`, async () => {
    const { document, dom } = await createPage(mobile);
    const toggle = document.getElementById('toggle_sitemenu');

    for (const selector of ['#zenlike__navigation a', '#zenlike__tools a']) {
      toggle.click();
      document.querySelector(selector).click();
      assert.equal(toggle.getAttribute('aria-expanded'), 'false', selector);
    }
    dom.window.close();
  });
}

test('closes the desktop dropdown on outside clicks only', async () => {
  const { document, dom } = await createPage(false);
  const toggle = document.getElementById('toggle_sitemenu');

  toggle.click();
  document.querySelector('[name="zenlike-theme"]').click();
  assert.equal(toggle.getAttribute('aria-expanded'), 'true');

  document.getElementById('dokuwiki__content').click();
  assert.equal(toggle.getAttribute('aria-expanded'), 'false');
  dom.window.close();
});

test('keeps the mobile menu open when the page below is clicked', async () => {
  const { document, dom } = await createPage();
  const toggle = document.getElementById('toggle_sitemenu');

  toggle.click();
  document.getElementById('dokuwiki__content').click();

  assert.equal(toggle.getAttribute('aria-expanded'), 'true');
  dom.window.close();
});

test('closes the menu when the viewport switches layouts', async () => {
  const { document, dom, setMobile } = await createPage();
  const header = document.getElementById('zenlikeheader');
  const toggle = document.getElementById('toggle_sitemenu');

  toggle.click();
  setMobile(false);

  assert.equal(toggle.getAttribute('aria-expanded'), 'false');
  assert.equal(header.classList.contains('menu-open'), false);
  dom.window.close();
});
