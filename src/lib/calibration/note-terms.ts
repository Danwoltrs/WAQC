import { WHEEL, type WheelNodeDef } from '@/lib/cva/flavor-wheel-data'
import { WHEEL_TERMS } from './i18n/terms'
import type { Locale } from './types'

/**
 * What the table wrote in its notes, as terms and how many cuppers wrote
 * each. The same word counts once however it was written (capitals, accents,
 * plurals) and in whichever language the cupper wrote it: the flavour wheel
 * names every flavour in English, Portuguese, Chinese and Japanese, and a
 * short list does the same for body, acidity and finish ("corpo cremoso",
 * "creamy body"). "Final limpo e prolongado" is a clean finish and a long
 * one; "low acidity" and "acidez baixa" are one term. A cupper who writes a
 * word twice still counts once. Words outside both lists count as written.
 */

export type NoteTermKind = 'flavor' | 'structure' | 'word'

export interface NoteTerm {
  key: string
  /** In the reader's language; a word outside the lists as the cuppers wrote it. */
  label: string
  cuppers: number
  kind: NoteTermKind
  /** The flavour wheel family the flavour belongs to, for its colour. */
  family?: string
}

export interface NoteInput {
  participant_id: string
  text: string
}

type Labels = readonly [en: string, pt: string, zh: string, ja: string]
const AT: Record<Locale, 0 | 1 | 2 | 3> = { en: 0, pt: 1, zh: 2, ja: 3 }

interface Entry {
  key: string
  kind: NoteTermKind
  labels?: Labels
  family?: string
}

/* ---------- body, acidity and finish ---------- */

type Dim = 'body' | 'acidity' | 'finish'

const DIMS: Record<Dim, string[]> = {
  body: ['body', 'corpo', 'cuerpo', 'mouthfeel', '醇厚', '醇度', '口感', 'ボディ', 'ボディー'],
  acidity: ['acidity', 'acidez', 'acid', '酸度', '酸味', '酸質'],
  finish: ['finish', 'aftertaste', 'final', 'finalizacao', 'retrogosto', 'residual', '余韵', '回味', '后味', '後味', '余韻', 'アフターテイスト', 'フィニッシュ'],
}

/** What a body, an acidity or a finish was called, and the words for it. */
const QUALITIES: Record<Dim, Record<string, { labels: Labels; words: string[] }>> = {
  body: {
    creamy: { labels: ['Creamy body', 'Corpo cremoso', '奶油般醇厚', 'クリーミーなボディ'], words: ['creamy', 'cremoso', 'cremosa', 'cremosidade', 'クリーミー', '奶油感'] },
    silky: { labels: ['Silky body', 'Corpo sedoso', '丝滑醇厚', 'シルキーなボディ'], words: ['silky', 'sedoso', 'sedosa', 'velvety', 'aveludado', 'aveludada', 'シルキー', '丝滑'] },
    medium: { labels: ['Medium body', 'Corpo médio', '中等醇厚', 'ミディアムボディ'], words: ['medium', 'medio', 'media', 'moderado', 'moderada', '中等', 'ミディアム'] },
    full: { labels: ['Full body', 'Bem encorpado', '醇厚饱满', 'フルボディ'], words: ['full', 'heavy', 'pesado', 'denso', 'densa', 'dense', 'alto', '饱满', 'フル'] },
    light: { labels: ['Light body', 'Corpo leve', '轻盈醇厚', 'ライトボディ'], words: ['light', 'leve', 'ligeiro', 'thin', 'fino', '轻盈', 'ライト'] },
    round: { labels: ['Round body', 'Corpo redondo', '圆润醇厚', '丸みのあるボディ'], words: ['round', 'redondo', 'redonda', '圆润', '丸み'] },
    juicy: { labels: ['Juicy body', 'Corpo suculento', '多汁口感', 'ジューシーなボディ'], words: ['juicy', 'suculento', 'suculenta', '多汁', 'ジューシー'] },
    syrupy: { labels: ['Syrupy body', 'Corpo licoroso', '糖浆般醇厚', 'シロップのようなボディ'], words: ['syrupy', 'xaroposo', 'licoroso', '糖浆', 'シロップ'] },
  },
  acidity: {
    low: { labels: ['Low acidity', 'Acidez baixa', '低酸度', '穏やかな酸味'], words: ['low', 'baixa', 'baixo', 'soft', 'suave', 'mild', 'delicada', '低', '穏やか', '柔和'] },
    medium: { labels: ['Medium acidity', 'Acidez média', '中等酸度', '中程度の酸味'], words: ['medium', 'media', 'medio', 'moderada', 'moderado', '中等', '中程度'] },
    high: { labels: ['High acidity', 'Acidez alta', '高酸度', '高い酸味'], words: ['high', 'alta', 'alto', '高', '高い'] },
    bright: { labels: ['Bright acidity', 'Acidez brilhante', '明亮酸度', '明るい酸味'], words: ['bright', 'brilhante', 'vibrante', 'vibrant', 'lively', 'viva', 'vivo', '明亮', '明るい'] },
    citric: { labels: ['Citric acidity', 'Acidez cítrica', '柑橘酸', '柑橘系の酸味'], words: ['citric', 'citrica', 'citrico', '柑橘', '柑橘系'] },
    malic: { labels: ['Malic acidity', 'Acidez málica', '苹果酸', 'リンゴ酸'], words: ['malic', 'malica', '苹果酸', 'リンゴ酸'] },
  },
  finish: {
    long: { labels: ['Long finish', 'Final longo', '余韵悠长', '長い余韻'], words: ['long', 'longo', 'longa', 'prolongado', 'prolongada', 'persistente', 'persistent', 'lasting', 'lingering', 'duradouro', '悠长', '長い'] },
    short: { labels: ['Short finish', 'Final curto', '余韵短', '短い余韻'], words: ['short', 'curto', 'curta', '短'] },
    clean: { labels: ['Clean finish', 'Final limpo', '干净的余韵', 'クリーンな余韻'], words: ['clean', 'limpo', 'limpa', '干净', 'クリーン'] },
    sweet: { labels: ['Sweet finish', 'Final doce', '甜感余韵', '甘い余韻'], words: ['sweet', 'doce', '甜', '甘い'] },
    dry: { labels: ['Dry finish', 'Final seco', '干涩余韵', 'ドライな余韻'], words: ['dry', 'seco', 'seca', 'adstringente', 'astringent', '干涩', 'ドライ'] },
  },
}

/** Words that name a body or a finish on their own: "cremoso" is a creamy body. */
const ALONE: Record<string, [Dim, string]> = {
  creamy: ['body', 'creamy'], cremoso: ['body', 'creamy'], cremosa: ['body', 'creamy'],
  silky: ['body', 'silky'], sedoso: ['body', 'silky'], sedosa: ['body', 'silky'], velvety: ['body', 'silky'], aveludado: ['body', 'silky'],
  juicy: ['body', 'juicy'], suculento: ['body', 'juicy'], syrupy: ['body', 'syrupy'], xaroposo: ['body', 'syrupy'],
  prolongado: ['finish', 'long'], prolongada: ['finish', 'long'], persistente: ['finish', 'long'], lingering: ['finish', 'long'], lasting: ['finish', 'long'],
}

/** Terms of their own, outside the wheel. */
const OWN: { entry: Entry; words: string[] }[] = [
  { entry: { key: 'body:full', kind: 'structure', labels: QUALITIES.body.full.labels }, words: ['encorpado', 'encorpada', 'full bodied', 'full body'] },
  { entry: { key: 'balanced', kind: 'structure', labels: ['Balanced', 'Equilibrado', '平衡', 'バランスが良い'] }, words: ['balanced', 'balance', 'equilibrado', 'equilibrada', 'equilibrio', '平衡', 'バランス'] },
  { entry: { key: 'clean', kind: 'structure', labels: ['Clean cup', 'Xícara limpa', '干净', 'クリーンカップ'] }, words: ['clean cup', 'xicara limpa', 'clean', 'limpo', 'limpa'] },
  { entry: { key: 'espresso', kind: 'structure', labels: ['Good for espresso', 'Bom para espresso', '适合意式浓缩', 'エスプレッソ向き'] }, words: ['espresso', 'expresso', 'エスプレッソ', '意式浓缩'] },
  { entry: { key: 'filter', kind: 'structure', labels: ['Good for filter', 'Bom para filtrado', '适合手冲', 'フィルター向き'] }, words: ['filter', 'filtrado', 'filtro', 'coado', 'pour over', '手冲', 'ハンドドリップ'] },
  // flavours the wheel names otherwise, as cuppers write them
  { entry: { key: 'flavor:earthy', kind: 'flavor', family: 'Other', labels: ['Earthy', 'Terroso', '泥土味', '土っぽい'] }, words: ['earthy', 'terroso', 'terrosa', '泥土', '土っぽい'] },
  { entry: { key: 'flavor:caramel', kind: 'flavor', family: 'Sweet', labels: ['Caramel', 'Caramelo', '焦糖', 'キャラメル'] }, words: ['caramel', 'caramelo', 'caramelized', 'caramelizado', 'caramelizada', 'toffee', '焦糖', 'キャラメル'] },
  { entry: { key: 'flavor:milk chocolate', kind: 'flavor', family: 'Nutty/Cocoa', labels: ['Milk chocolate', 'Chocolate ao leite', '牛奶巧克力', 'ミルクチョコレート'] }, words: ['milk chocolate', 'chocolate ao leite', 'chocolate de leite', 'chocolate con leche', '牛奶巧克力', 'ミルクチョコレート'] },
  // and flavours the wheel leaves out
  { entry: { key: 'flavor:bergamot', kind: 'flavor', family: 'Fruity', labels: ['Bergamot', 'Bergamota', '佛手柑', 'ベルガモット'] }, words: ['bergamot', 'bergamota', '佛手柑', 'ベルガモット'] },
  { entry: { key: 'flavor:tangerine', kind: 'flavor', family: 'Fruity', labels: ['Tangerine', 'Tangerina', '橘子', 'みかん'] }, words: ['tangerine', 'mandarin', 'tangerina', 'mexerica', 'ponkan', '橘子', 'みかん', 'マンダリン'] },
  { entry: { key: 'flavor:passion fruit', kind: 'flavor', family: 'Fruity', labels: ['Passion fruit', 'Maracujá', '百香果', 'パッションフルーツ'] }, words: ['passion fruit', 'passionfruit', 'maracuja', '百香果', 'パッションフルーツ'] },
  { entry: { key: 'flavor:tropical fruit', kind: 'flavor', family: 'Fruity', labels: ['Tropical fruit', 'Frutas tropicais', '热带水果', 'トロピカルフルーツ'] }, words: ['tropical fruit', 'tropical fruits', 'fruta tropical', 'frutas tropicais', 'tropical', '热带水果', 'トロピカルフルーツ'] },
  { entry: { key: 'flavor:yellow fruit', kind: 'flavor', family: 'Fruity', labels: ['Yellow fruit', 'Frutas amarelas', '黄色水果', '黄色い果実'] }, words: ['yellow fruit', 'yellow fruits', 'fruta amarela', 'frutas amarelas', '黄色水果', '黄色い果実'] },
  { entry: { key: 'flavor:plum', kind: 'flavor', family: 'Fruity', labels: ['Plum', 'Ameixa', '李子', 'プラム'] }, words: ['plum', 'ameixa', '李子', 'プラム'] },
  { entry: { key: 'flavor:apricot', kind: 'flavor', family: 'Fruity', labels: ['Apricot', 'Damasco', '杏', 'アプリコット'] }, words: ['apricot', 'damasco', '杏子', 'アプリコット'] },
  { entry: { key: 'flavor:hibiscus', kind: 'flavor', family: 'Floral', labels: ['Hibiscus', 'Hibisco', '洛神花', 'ハイビスカス'] }, words: ['hibiscus', 'hibisco', '洛神花', 'ハイビスカス'] },
]

/** More words for a wheel flavour, as cuppers write them. */
const MORE: Record<string, string[]> = {
  'Dried Fruit': ['dried fruit', 'fruta seca', 'fruta passa'],
  Raisin: ['uva passa', 'uvas passas', 'passas'],
  Honey: ['mel', 'miel'],
  Nutty: ['nozes', 'noz', 'nuts', 'nut', 'castanha'],
  Cocoa: ['cacau', 'cacao'],
  'Dark Chocolate': ['chocolate amargo', 'chocolate meio amargo', 'bitter chocolate', 'bittersweet chocolate'],
  'Brown Sugar': ['acucar mascavo', 'rapadura', 'panela'],
  Molasses: ['melaco'],
  Sweet: ['doce', 'dulce', 'sweetness', 'docura', 'adocicado'],
  Winey: ['vinoso', 'winy'],
  Floral: ['flores', 'flower', 'florais'],
  Spices: ['spicy', 'especiado', 'condimentado'],
  Woody: ['amadeirado', 'wood'],
  Berry: ['red fruit', 'fruta vermelha', 'fruto vermelho', 'frutos vermelhos'],
  'Citrus Fruit': ['citrus', 'citrico', 'citrica'],
}

/** Wheel names too plain to stand for a flavour. */
const NOT_A_FLAVOR = new Set(['Other', 'Overall Sweet', 'Sweet Aromatics'])

/* ---------- words ---------- */

const STOP = new Set(
  (
    'e de da do das dos com para por em no na nos nas um uma uns umas o a os as ao aos muito muita pouco pouca levemente ligeiramente bem mais menos bom boa otimo otima ' +
    'nota notas sabor sabores toque toques presenca lembra lembrando tipo bastante algo tambem mas que se cafe xicara aroma aromas ' +
    'and the an of with for to in on at some slightly very bit little hint hints notes note touch good nice great quite really but also like flavor flavour flavors taste cup coffee ' +
    'is it its has have more less a bit lot lots of y con el la los las un una del muy poco'
  ).split(' '),
)
const NOT = new Set(['sem', 'nao', 'no', 'not', 'without', 'sin', 'nenhum', 'nenhuma'])
const JOIN = new Set(['e', 'and', 'y', '&', 'com', 'with', 'mas', 'but', 'plus'])

const CJK = /[\u2e80-\u9fff\u30a0-\u30ff\u3040-\u309f\uac00-\ud7af]/

/** Lowercase, without accents. */
export function plain(s: string): string {
  return s.normalize('NFD').replace(/[\u0300-\u036f]/g, '').toLowerCase()
}

/** One form for singular and plural, in English and Portuguese. */
export function stem(word: string): string {
  const w = word
  if (w.length <= 3 || CJK.test(w)) return w
  if (w.endsWith('ies')) return `${w.slice(0, -3)}y`
  if (w.endsWith('oes')) return `${w.slice(0, -3)}ao`
  if (w.endsWith('ais')) return `${w.slice(0, -3)}al`
  if (w.endsWith('eis')) return `${w.slice(0, -3)}el`
  if (w.endsWith('zes') || w.endsWith('ores')) return w.slice(0, -2)
  if (w.endsWith('s') && !/(ss|us|is)$/.test(w)) return w.slice(0, -1)
  return w
}

const tokens = (s: string) => plain(s).split(/[^\p{L}\p{N}&]+/u).filter(Boolean).map(stem)

/* ---------- the lexicon, built once ---------- */

type Phrase = { words: string[]; entry: Entry }
type Lexicon = {
  phrases: Map<string, Phrase[]>
  cjk: { text: string; entry: Entry }[]
  dim: Map<string, Dim>
  quality: Map<Dim, Map<string, string>>
}

let LEXICON: Lexicon | null = null

function lexicon(): Lexicon {
  if (LEXICON) return LEXICON
  const phrases = new Map<string, Phrase[]>()
  const cjk: { text: string; entry: Entry }[] = []
  const taken = new Set<string>()
  const add = (word: string, entry: Entry) => {
    const p = plain(word).trim()
    if (!p) return
    if (CJK.test(p)) {
      if (!cjk.some((c) => c.text === p)) cjk.push({ text: p, entry })
      return
    }
    const words = tokens(p)
    const id = words.join(' ')
    if (!words.length || taken.has(id)) return
    taken.add(id)
    const list = phrases.get(words[0]) ?? []
    list.push({ words, entry })
    phrases.set(words[0], list)
  }

  for (const { entry, words } of OWN) for (const w of words) add(w, entry)

  // the wheel: every name, then the halves of "Musty/Earthy" where free
  const nodes: { node: WheelNodeDef; family: string }[] = []
  const walk = (list: readonly WheelNodeDef[], family?: string) => {
    for (const node of list) {
      nodes.push({ node, family: family ?? node.n })
      if (node.k) walk(node.k, family ?? node.n)
    }
  }
  walk(WHEEL)
  const entries = new Map<string, Entry>()
  const entryOf = (name: string, family: string) => {
    let e = entries.get(name)
    if (!e) {
      const tr = WHEEL_TERMS[name]
      e = { key: `flavor:${name}`, kind: 'flavor', family, labels: [name, tr?.[0] ?? name, tr?.[1] ?? name, tr?.[2] ?? name] }
      entries.set(name, e)
    }
    return e
  }
  const names = nodes.filter(({ node }) => !NOT_A_FLAVOR.has(node.n))
  for (const { node, family } of names) {
    const e = entryOf(node.n, family)
    for (const w of [node.n, ...(WHEEL_TERMS[node.n] ?? []), ...(MORE[node.n] ?? [])]) add(w, e)
  }
  // "Moldy/Damp": "moldy" and "damp" each name a flavour of their own, "Mofo" and "Úmido"
  for (const { node, family } of names) {
    if (!node.n.includes('/')) continue
    const halves = node.n.split('/')
    const tr = (WHEEL_TERMS[node.n] ?? []).map((w) => w.split('/'))
    halves.forEach((half, j) => {
      const own = tr.length === 3 && tr.every((h) => h.length === halves.length)
      const e: Entry = own
        ? { key: `flavor:${half}`, kind: 'flavor', family, labels: [half, tr[0][j], tr[1][j], tr[2][j]] }
        : entryOf(node.n, family)
      add(half, e)
      if (own) tr.forEach((h) => add(h[j], e))
    })
  }
  for (const list of phrases.values()) list.sort((a, b) => b.words.length - a.words.length)
  cjk.sort((a, b) => b.text.length - a.text.length)

  const dim = new Map<string, Dim>()
  for (const [d, words] of Object.entries(DIMS) as [Dim, string[]][]) for (const w of words) dim.set(stem(plain(w)), d)
  const quality = new Map<Dim, Map<string, string>>()
  for (const [d, qs] of Object.entries(QUALITIES) as [Dim, (typeof QUALITIES)[Dim]][]) {
    const m = new Map<string, string>()
    for (const [q, { words }] of Object.entries(qs)) for (const w of words) m.set(stem(plain(w)), q)
    quality.set(d, m)
  }
  LEXICON = { phrases, cjk, dim, quality }
  return LEXICON
}

const structure = (d: Dim, q: string): Entry => ({ key: `${d}:${q}`, kind: 'structure', labels: QUALITIES[d][q].labels })

/* ---------- reading the notes ---------- */

type Found = { entry: Entry; surface: string }

/** Every term in one note, in order, with the words as the cupper wrote them. */
export function termsInNote(text: string): Found[] {
  const lex = lexicon()
  const found: Found[] = []
  for (const sentence of text.split(/[.;!?\n]+/)) {
    let lastDim: Dim | null = null
    // a fragment is what sits between commas, slashes, brackets and "and"
    const fragments: { orig: string; key: string }[][] = [[]]
    for (const raw of sentence.split(/([,/()]+|\s+)/)) {
      if (!raw.trim() || /^[,/()]+$/.test(raw)) {
        if (/[,/()]/.test(raw) && fragments[fragments.length - 1].length) fragments.push([])
        continue
      }
      const p = plain(raw)
      if (JOIN.has(p)) {
        if (fragments[fragments.length - 1].length) fragments.push([])
        continue
      }
      // "Uva-passa" is two words; each keeps its own spelling for the label
      const pieces = p.split(/[^\p{L}\p{N}]+/u).filter(Boolean)
      const origs = raw.normalize('NFC').split(/[^\p{L}\p{N}]+/u).filter(Boolean)
      pieces.forEach((piece, j) => fragments[fragments.length - 1].push({ orig: origs.length === pieces.length ? origs[j] : piece, key: stem(piece) }))
    }

    for (const frag of fragments) {
      if (!frag.length) continue
      // Chinese and Japanese run without spaces: look for the words inside
      const joined = frag.map((t) => t.key).join(' ')
      if (CJK.test(joined)) {
        let rest = plain(frag.map((t) => t.orig).join(''))
        for (const d of Object.keys(DIMS) as Dim[])
          for (const w of DIMS[d])
            if (rest.includes(plain(w)))
              for (const [q, { words }] of Object.entries(QUALITIES[d]))
                for (const qw of words) if (CJK.test(qw) && rest.includes(qw)) {
                  found.push({ entry: structure(d, q), surface: qw })
                  rest = rest.split(qw).join(' ')
                }
        for (const c of lex.cjk) if (rest.includes(c.text)) {
          found.push({ entry: c.entry, surface: c.text })
          rest = rest.split(c.text).join(' ')
        }
      }

      const fragDim = frag.map((t) => lex.dim.get(t.key)).find(Boolean) ?? null
      // "e prolongado" after "final limpo": still the finish
      const inherited = !fragDim && lastDim && frag.some((t) => lex.quality.get(lastDim!)!.has(t.key)) ? lastDim : null
      const d = fragDim ?? inherited
      let negated = false
      for (let k = 0; k < frag.length; ) {
        const t = frag[k]
        if (NOT.has(t.key)) { negated = true; k++; continue }
        const phrase = (lex.phrases.get(t.key) ?? []).find((p) => p.words.every((w, j) => frag[k + j]?.key === w))
        const len = phrase?.words.length ?? 0
        const q = d ? lex.quality.get(d)!.get(t.key) : undefined
        let take: Found | null = null
        let step = 1
        if (phrase && len > 1) {
          take = { entry: phrase.entry, surface: frag.slice(k, k + len).map((x) => x.orig).join(' ') }
          step = len
        } else if (d && q) take = { entry: structure(d, q), surface: '' }
        else if (lex.dim.has(t.key)) take = null
        else if (phrase) take = { entry: phrase.entry, surface: t.orig }
        else if (!d && ALONE[t.key]) take = { entry: structure(...ALONE[t.key]), surface: t.orig }
        else if (!STOP.has(t.key) && /^\p{L}{3,}$/u.test(t.key) && !CJK.test(t.key)) take = { entry: { key: `word:${t.key}`, kind: 'word' }, surface: t.orig }
        if (take && !negated) found.push(take)
        k += step
      }
      if (fragDim) lastDim = fragDim
    }
  }
  return found
}

/** Every term the table wrote, most cuppers first. */
export function noteTerms(notes: NoteInput[], locale: Locale): NoteTerm[] {
  const by = new Map<string, { entry: Entry; who: Set<string>; surfaces: Map<string, number> }>()
  for (const n of notes) {
    for (const { entry, surface } of termsInNote(n.text)) {
      const e = by.get(entry.key) ?? { entry, who: new Set<string>(), surfaces: new Map<string, number>() }
      if (!e.who.has(n.participant_id) && surface) e.surfaces.set(surface.toLowerCase(), (e.surfaces.get(surface.toLowerCase()) ?? 0) + 1)
      e.who.add(n.participant_id)
      by.set(entry.key, e)
    }
  }
  const kindOrder: Record<NoteTermKind, number> = { flavor: 0, structure: 1, word: 2 }
  return [...by.values()]
    .map(({ entry, who, surfaces }) => {
      const written = [...surfaces.entries()].sort((a, b) => b[1] - a[1])[0]?.[0] ?? entry.key.split(':').pop()!
      const label = entry.labels ? entry.labels[AT[locale]] : written
      return { key: entry.key, label: label.charAt(0).toUpperCase() + label.slice(1), cuppers: who.size, kind: entry.kind, family: entry.family }
    })
    .sort((a, b) => b.cuppers - a.cuppers || kindOrder[a.kind] - kindOrder[b.kind] || a.label.localeCompare(b.label))
}

/**
 * What the tally shows: in each column (flavours; body, acidity, finish and
 * the rest) the terms more than one cupper wrote, up to `rows`; when fewer
 * than three terms repeat at all, terms written once fill the columns too.
 * Everything else is listed underneath.
 */
export function tallyTerms(terms: NoteTerm[], rows: number): { flavors: NoteTerm[]; others: NoteTerm[]; rest: NoteTerm[] } {
  const repeats = terms.filter((t) => t.cuppers > 1).length >= 3
  const pick = (list: NoteTerm[]) => list.filter((t) => !repeats || t.cuppers > 1).slice(0, rows)
  const flavors = pick(terms.filter((t) => t.kind === 'flavor'))
  const others = pick(terms.filter((t) => t.kind !== 'flavor'))
  const shown = new Set([...flavors, ...others].map((t) => t.key))
  return { flavors, others, rest: terms.filter((t) => !shown.has(t.key)) }
}

/** Notes more than one cupper wrote word for word, capitals, accents and stops aside. */
export function sameNotes(notes: NoteInput[]): { text: string; cuppers: number }[] {
  const by = new Map<string, { text: string; who: Set<string> }>()
  for (const n of notes) {
    const key = plain(n.text).replace(/[^\p{L}\p{N}]+/gu, ' ').trim()
    if (!key) continue
    const e = by.get(key) ?? { text: n.text.trim(), who: new Set<string>() }
    e.who.add(n.participant_id)
    by.set(key, e)
  }
  return [...by.values()]
    .filter((e) => e.who.size > 1)
    .map((e) => ({ text: e.text, cuppers: e.who.size }))
    .sort((a, b) => b.cuppers - a.cuppers)
}
