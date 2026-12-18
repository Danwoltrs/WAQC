import { describe, expect, it } from 'vitest'
import { noteTerms, sameNotes, tallyTerms, termsInNote, type NoteTerm } from './note-terms'

const notes = (...texts: string[]) => texts.map((text, k) => ({ participant_id: `p${k}`, text }))
const keys = (text: string) => termsInNote(text).map((f) => f.entry.key)
const tally = (terms: NoteTerm[]) => terms.map((t) => `${t.label} ${t.cuppers}`)

describe('note terms', () => {
  it('counts the same flavour once per cupper, in whatever language it was written', () => {
    const terms = noteTerms(notes('Frutas secas, chocolate ao leite.', 'Dried fruit, milk chocolate, caramel.', 'Frutas secas. Caramelo, frutas secas.'), 'pt')
    expect(tally(terms).slice(0, 3)).toEqual(['Frutas secas 3', 'Caramelo 2', 'Chocolate ao leite 2'])
  })

  it('labels a term in the reader’s language', () => {
    const n = notes('Caramelo, corpo cremoso.', 'Caramel, creamy body.')
    expect(tally(noteTerms(n, 'en'))).toEqual(['Caramel 2', 'Creamy body 2'])
    expect(tally(noteTerms(n, 'ja'))).toEqual(['キャラメル 2', 'クリーミーなボディ 2'])
  })

  it('keeps a quality with its dimension, and the next one after “e”', () => {
    expect(keys('Final limpo e prolongado')).toEqual(['finish:clean', 'finish:long'])
    expect(keys('Corpo cremoso, acidez baixa')).toEqual(['body:creamy', 'acidity:low'])
  })

  it('leaves out what a note says is not there', () => {
    expect(keys('Sem defeitos, amora')).toEqual(['flavor:Blackberry'])
  })

  it('finds terms in Chinese and Japanese without spaces', () => {
    expect(keys('巧克力和焦糖')).toEqual(expect.arrayContaining(['flavor:Chocolate', 'flavor:caramel']))
  })

  it('puts a flavour the wheel leaves out among the flavours', () => {
    expect(noteTerms(notes('Chá preto, bergamota.'), 'pt').find((t) => t.label === 'Bergamota')).toMatchObject({ kind: 'flavor', family: 'Fruity' })
  })
})

describe('tally', () => {
  const t = (label: string, cuppers: number, kind: NoteTerm['kind'] = 'flavor'): NoteTerm => ({ key: label, label, cuppers, kind })

  it('shows what more than one cupper wrote, the rest underneath', () => {
    const { flavors, others, rest } = tallyTerms([t('A', 4), t('B', 3), t('X', 2, 'structure'), t('C', 1), t('Y', 1, 'structure')], 7)
    expect(flavors.map((x) => x.label)).toEqual(['A', 'B'])
    expect(others.map((x) => x.label)).toEqual(['X'])
    expect(rest.map((x) => x.label)).toEqual(['C', 'Y'])
  })

  it('fills in with terms written once when little repeats, up to the rows there are', () => {
    const { flavors, others, rest } = tallyTerms([t('A', 2), t('B', 1), t('C', 1), t('D', 1), t('X', 1, 'word')], 3)
    expect(flavors.map((x) => x.label)).toEqual(['A', 'B', 'C'])
    expect(others.map((x) => x.label)).toEqual(['X'])
    expect(rest.map((x) => x.label)).toEqual(['D'])
  })

  it('finds notes written word for word by more than one cupper', () => {
    expect(sameNotes(notes('Frutas secas.', 'frutas secas', 'Caramelo.', 'Frutas Secas!'))).toEqual([{ text: 'Frutas secas.', cuppers: 3 }])
  })
})
