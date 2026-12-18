// Japanese -> romaji for short strings (song titles, artist names).
// Takes a kuromoji tokenizer; no DOM, so it also runs under Node for tests.
(function (root) {
  'use strict';

  const JAPANESE = /[\u3040-\u30ff\u3400-\u4dbf\u4e00-\u9fff\uf900-\ufaff\uff66-\uff9f]/;
  const KANA_ONLY = /[\u3040-\u30ff\uff66-\uff9f]/;

  // Readings kuromoji gets wrong for well-known artists and songs.
  const KNOWN = {
    '米津玄師': 'Yonezu Kenshi', '宇多田ヒカル': 'Utada Hikaru', '椎名林檎': 'Shiina Ringo',
    '藤井風': 'Fujii Kaze', '星野源': 'Hoshino Gen', '坂本龍一': 'Sakamoto Ryuichi',
    '久石譲': 'Hisaishi Joe', '松任谷由実': 'Matsutoya Yumi', '竹内まりや': 'Takeuchi Mariya',
    '山下達郎': 'Yamashita Tatsuro', '中島みゆき': 'Nakajima Miyuki', '中島美嘉': 'Nakashima Mika',
    '美空ひばり': 'Misora Hibari', '安室奈美恵': 'Amuro Namie', '浜崎あゆみ': 'Hamasaki Ayumi',
    '東京事変': 'Tokyo Jihen', '優里': 'Yuuri', '菅田将暉': 'Suda Masaki', '平井堅': 'Hirai Ken',
    '福山雅治': 'Fukuyama Masaharu', '玉置浩二': 'Tamaki Koji', '尾崎豊': 'Ozaki Yutaka',
    '桑田佳祐': 'Kuwata Keisuke', '槇原敬之': 'Makihara Noriyuki', '小田和正': 'Oda Kazumasa',
    '井上陽水': 'Inoue Yosui', '中森明菜': 'Nakamori Akina', '松田聖子': 'Matsuda Seiko',
    '長渕剛': 'Nagabuchi Tsuyoshi', '森山直太朗': 'Moriyama Naotaro', '秦基博': 'Hata Motohiro',
    '緑黄色社会': 'Ryokuoushoku Shakai', '嵐': 'Arashi', '西野カナ': 'Nishino Kana',
    '大塚愛': 'Otsuka Ai', '宮本浩次': 'Miyamoto Hiroji', '稲葉浩志': 'Inaba Koshi',
    '斉藤和義': 'Saito Kazuyoshi', '梶浦由記': 'Kajiura Yuki', '澤野弘之': 'Sawano Hiroyuki',
    '菅野よう子': 'Kanno Yoko', '林原めぐみ': 'Hayashibara Megumi', '水樹奈々': 'Mizuki Nana',
    '花澤香菜': 'Hanazawa Kana', '乃木坂46': 'Nogizaka46', '櫻坂46': 'Sakurazaka46',
    '欅坂46': 'Keyakizaka46', '日向坂46': 'Hinatazaka46',
    '紅蓮華': 'Gurenge', '千本桜': 'Senbonzakura', '群青': 'Gunjo', '廻廻奇譚': 'Kaikai Kitan', '潜潜話': 'Hisohiso Banashi',
  };

  /**
   * Kanji alone can't tell Japanese from Chinese. Text with kana is Japanese; short
   * kanji-only text (names, short titles) is treated as Japanese; long kanji-only
   * text without kana is most likely Chinese and is left alone.
   */
  function looksJapanese(text) {
    if (KANA_ONLY.test(text)) return true;
    const han = text.match(/[\u3400-\u4dbf\u4e00-\u9fff\uf900-\ufaff]/g) || [];
    return han.length > 0 && han.length <= 6;
  }

  // --- kana -> romaji -------------------------------------------------------

  const BASE = {
    ア: 'a', イ: 'i', ウ: 'u', エ: 'e', オ: 'o', カ: 'ka', キ: 'ki', ク: 'ku', ケ: 'ke', コ: 'ko',
    サ: 'sa', シ: 'shi', ス: 'su', セ: 'se', ソ: 'so', タ: 'ta', チ: 'chi', ツ: 'tsu', テ: 'te', ト: 'to',
    ナ: 'na', ニ: 'ni', ヌ: 'nu', ネ: 'ne', ノ: 'no', ハ: 'ha', ヒ: 'hi', フ: 'fu', ヘ: 'he', ホ: 'ho',
    マ: 'ma', ミ: 'mi', ム: 'mu', メ: 'me', モ: 'mo', ヤ: 'ya', ユ: 'yu', ヨ: 'yo',
    ラ: 'ra', リ: 'ri', ル: 'ru', レ: 're', ロ: 'ro', ワ: 'wa', ヰ: 'i', ヱ: 'e', ヲ: 'wo', ン: 'n',
    ガ: 'ga', ギ: 'gi', グ: 'gu', ゲ: 'ge', ゴ: 'go', ザ: 'za', ジ: 'ji', ズ: 'zu', ゼ: 'ze', ゾ: 'zo',
    ダ: 'da', ヂ: 'ji', ヅ: 'zu', デ: 'de', ド: 'do', バ: 'ba', ビ: 'bi', ブ: 'bu', ベ: 'be', ボ: 'bo',
    パ: 'pa', ピ: 'pi', プ: 'pu', ペ: 'pe', ポ: 'po', ヴ: 'vu',
    ァ: 'a', ィ: 'i', ゥ: 'u', ェ: 'e', ォ: 'o', ャ: 'ya', ュ: 'yu', ョ: 'yo', ヮ: 'wa', ヵ: 'ka', ヶ: 'ke',
  };
  const PAIRS = {
    キャ: 'kya', キュ: 'kyu', キョ: 'kyo', シャ: 'sha', シュ: 'shu', ショ: 'sho', シェ: 'she',
    チャ: 'cha', チュ: 'chu', チョ: 'cho', チェ: 'che', ニャ: 'nya', ニュ: 'nyu', ニョ: 'nyo',
    ヒャ: 'hya', ヒュ: 'hyu', ヒョ: 'hyo', ミャ: 'mya', ミュ: 'myu', ミョ: 'myo',
    リャ: 'rya', リュ: 'ryu', リョ: 'ryo', ギャ: 'gya', ギュ: 'gyu', ギョ: 'gyo',
    ジャ: 'ja', ジュ: 'ju', ジョ: 'jo', ジェ: 'je', ヂャ: 'ja', ヂュ: 'ju', ヂョ: 'jo',
    ビャ: 'bya', ビュ: 'byu', ビョ: 'byo', ピャ: 'pya', ピュ: 'pyu', ピョ: 'pyo',
    ファ: 'fa', フィ: 'fi', フェ: 'fe', フォ: 'fo', フュ: 'fyu', ティ: 'ti', トゥ: 'tu', ディ: 'di',
    ドゥ: 'du', デュ: 'dyu', テュ: 'tyu', ウィ: 'wi', ウェ: 'we', ウォ: 'wo', ヴァ: 'va', ヴィ: 'vi',
    ヴェ: 've', ヴォ: 'vo', ツァ: 'tsa', ツィ: 'tsi', ツェ: 'tse', ツォ: 'tso', イェ: 'ye', クァ: 'kwa',
    グァ: 'gwa', スィ: 'si', ズィ: 'zi',
  };
  const MACRON = { a: 'ā', i: 'ī', u: 'ū', e: 'ē', o: 'ō' };

  function toKatakana(s) {
    return s.replace(/[\u3041-\u3096\u309d\u309e]/g, (c) => String.fromCharCode(c.charCodeAt(0) + 0x60));
  }

  /** Katakana/hiragana -> romaji. longVowels: 'simple' | 'macron' | 'full' */
  function kanaToRomaji(kana, longVowels = 'full') {
    const s = toKatakana(kana.normalize('NFKC'));
    let out = '';
    let sokuon = false;
    for (let i = 0; i < s.length; i++) {
      const c = s[i];
      if (c === 'ッ') { sokuon = true; continue; }
      if (c === 'ー') {
        const v = out.match(/[aeiou]$/)?.[0];
        if (v && longVowels === 'macron') out = out.slice(0, -1) + MACRON[v];
        else if (v && longVowels === 'full') out += v;
        continue;
      }
      let r = PAIRS[c + (s[i + 1] || '')];
      if (r) i++;
      else r = BASE[c];
      if (r === undefined) { sokuon = false; out += c; continue; }
      if (c === 'ン' && /^[aiueoy]/.test(BASE[s[i + 1]] || PAIRS[(s[i + 1] || '') + (s[i + 2] || '')] || '')) r = "n'";
      if (sokuon) { out += r.startsWith('ch') ? 't' : /^[a-z]/.test(r) && !/^[aiueon]/.test(r) ? r[0] : ''; sokuon = false; }
      out += r;
    }
    return out;
  }

  // Long vowels inside a word: "toukyou" -> "tokyo" (simple) or "tōkyō" (macron)
  function styleLongVowels(r, style) {
    if (style === 'full') return r;
    if (style === 'macron') return r.replace(/ou/g, 'ō').replace(/uu/g, 'ū');
    return r.replace(/ou/g, 'o').replace(/uu/g, 'u');
  }

  // --- tokens -> words ------------------------------------------------------

  const PUNCT = { '。': '.', '、': ',', '・': ' ', '「': '"', '」': '"', '『': '"', '』': '"', '〜': '~', '～': '~', '…': '...', '（': '(', '）': ')', '！': '!', '？': '?', '　': ' ', '【': '[', '】': ']' };
  const NO_SPACE_BEFORE = /^[.,!?)\]~"'…]/;
  const NO_SPACE_AFTER = /[(\["]$/;

  function tokenRomaji(t, opts) {
    const surface = t.surface_form;
    if (!JAPANESE.test(surface)) return surface.normalize('NFKC').replace(/[。、・「」『』〜～…（）！？　【】]/g, (c) => PUNCT[c]);
    if (t.pos === '助詞') {
      if (surface === 'は') return 'wa';
      if (surface === 'へ') return 'e';
      if (surface === 'を') return 'wo';
    }
    if (t.pos === '記号') return surface.replace(/./g, (c) => PUNCT[c] ?? c);
    const reading = t.reading && t.reading !== '*' ? t.reading : KANA_ONLY.test(surface) && !/[\u4e00-\u9fff]/.test(surface) ? surface : null;
    if (!reading) return surface; // unknown kanji: leave as is rather than guess
    let r = kanaToRomaji(reading, opts.longVowels);
    if (t.pos === '名詞' && /[\u4e00-\u9fff]/.test(surface)) r = styleLongVowels(r, opts.longVowels);
    return r;
  }

  // Does this token belong to the previous word? ("shira"+"nai", "ai"+"shiteru")
  function attaches(t, prev) {
    if (!prev) return false;
    const p = prev.pos;
    if (t.pos === '助動詞') return p === '動詞' || p === '形容詞' || p === '助動詞';
    if (t.pos === '助詞' && t.pos_detail_1 === '接続助詞' && (t.surface_form === 'て' || t.surface_form === 'で')) return p === '動詞' || p === '助動詞' || p === '形容詞';
    if (t.pos === '動詞' && t.pos_detail_1 === '非自立') return true;
    if (t.pos === '動詞' && t.pos_detail_1 === '接尾') return true;
    if (t.pos === '名詞' && t.pos_detail_1 === '接尾') return p === '名詞';
    return false;
  }


  /**
   * Romanize `text`. Returns null when there is nothing Japanese in it.
   * opts: { longVowels: 'simple'|'macron'|'full', capitalize: bool, overrides: {jp: romaji} }
   */
  function romanize(text, tokenizer, opts = {}) {
    opts = { longVowels: 'simple', capitalize: true, overrides: {}, ...opts };
    if (!text || !JAPANESE.test(text)) return null;
    const whole = text.trim();
    const squashed = whole.replace(/[\s\u3000]+/g, ''); // "米津 玄師" == "米津玄師"
    if (opts.overrides[whole] || opts.overrides[squashed]) return opts.overrides[whole] || opts.overrides[squashed];
    if (KNOWN[squashed]) return KNOWN[squashed];

    // Known names inside longer strings, e.g. "米津玄師, 菅田将暉"
    const pieces = [];
    const known = { ...KNOWN, ...opts.overrides };
    const names = Object.keys(known).sort((a, b) => b.length - a.length);
    let rest = text;
    while (rest) {
      let best = -1, name = null;
      for (const n of names) {
        const i = rest.indexOf(n);
        if (i !== -1 && (best === -1 || i < best)) { best = i; name = n; }
      }
      if (best === -1) { pieces.push({ text: rest }); break; }
      if (best > 0) pieces.push({ text: rest.slice(0, best) });
      pieces.push({ fixed: known[name] });
      rest = rest.slice(best + name.length);
    }

    // Whatever isn't a known name must look Japanese (not Chinese) to be converted
    const unknownText = pieces.filter((p) => p.text).map((p) => p.text).join('');
    if (JAPANESE.test(unknownText) && !looksJapanese(unknownText)) return null;

    let out = '';
    // Particles and helper words ("no", "wa", "na", "de") stay lowercase unless they start the title
    const pushWord = (word, head) => {
      if (!word) return;
      const small = head && (head.pos === '助詞' || head.pos === '助動詞') && out.trim();
      if (opts.capitalize && head && !small) word = word.replace(/^[a-zāīūēō]/, (c) => c.toUpperCase());
      push(word);
    };
    const push = (word) => {
      if (!word) return;
      if (/^\s+$/.test(word)) { if (out && !out.endsWith(' ')) out += ' '; return; }
      if (out && !out.endsWith(' ') && !NO_SPACE_BEFORE.test(word) && !NO_SPACE_AFTER.test(out)) out += ' ';
      out += word;
    };

    for (const piece of pieces) {
      if (piece.fixed) { push(piece.fixed); continue; }
      if (!JAPANESE.test(piece.text)) {
        // keep Latin text and its own spacing as written
        const t = piece.text.normalize('NFKC');
        if (/^\s/.test(t) && out && !out.endsWith(' ')) out += ' ';
        out += t.trim().length ? t.trimStart() : '';
        if (/\s$/.test(t) && !out.endsWith(' ')) out += ' ';
        continue;
      }
      let word = '';
      let head = null;
      let prev = null;
      for (const t of tokenizer.tokenize(piece.text)) {
        const r = tokenRomaji(t, opts);
        if (/^\s+$/.test(t.surface_form)) { pushWord(word, head); word = ''; push(' '); prev = null; continue; }
        if (attaches(t, prev)) word += r;
        else if (!JAPANESE.test(t.surface_form) && prev && !JAPANESE.test(prev.surface_form) && t.pos !== '記号') word += r;
        else { pushWord(word, head); word = r; head = JAPANESE.test(t.surface_form) ? t : null; }
        prev = t;
      }
      pushWord(word, head);
    }
    return out.replace(/\s+/g, ' ').trim();
  }

  const api = { romanize, kanaToRomaji, looksJapanese, JAPANESE, KNOWN };
  if (typeof module !== 'undefined' && module.exports) module.exports = api;
  else root.Romaji = api;
})(globalThis);
