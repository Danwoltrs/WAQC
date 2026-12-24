import type { RequestKind } from './types'

export interface RequestEmailCopy {
  headings: { contract: string; sellerRef: string; buyerRef: string; quality: string; bags: string; vessel: string; etd: string }
  urgent: (ordinalText: string) => string
  greeting: (g: string) => string
  intro: Record<RequestKind, (plural: boolean) => string>
  sendToLab: (plural: boolean) => string
  firstVessel: (dayMonth: string) => string
  closing: Record<RequestKind, string>
  signOff: string
}

export const REQUEST_COPY: Record<'en' | 'pt', RequestEmailCopy> = {
  en: {
    headings: { contract: 'Contract', sellerRef: 'Seller ref', buyerRef: 'Buyer ref', quality: 'Quality', bags: 'Bags', vessel: 'Vessel', etd: 'ETD' },
    urgent: (o) => `URGENT – this is our ${o} request.`,
    greeting: (g) => `Dear ${g},`,
    intro: {
      stuffing: (p) =>
        `Please let us know the stuffing date, time and place for the contract${p ? 's' : ''} below, so we can draw the shipment sample (SS) at the warehouse, or arrange for you to send it to our lab.`,
      send_ss: () => '',
    },
    sendToLab: (p) => `Please send one shipment sample (SS) of each container of the contract${p ? 's' : ''} below to our lab:`,
    firstVessel: (d) => `The first vessel leaves on ${d}.`,
    closing: {
      stuffing: 'Please reply to this email with the date, time and warehouse address.',
      send_ss: 'Please reply with the courier and tracking number once sent.',
    },
    signOff: 'Best regards,\nWolthers & Associates',
  },
  pt: {
    headings: { contract: 'Contrato', sellerRef: 'Ref. vendedor', buyerRef: 'Ref. comprador', quality: 'Qualidade', bags: 'Sacas', vessel: 'Navio', etd: 'ETD' },
    urgent: (o) => `URGENTE – este é o nosso ${o} pedido.`,
    greeting: (g) => (g === 'all' ? 'Prezados,' : `Prezado(a) ${g},`),
    intro: {
      stuffing: (p) =>
        `Favor nos informar data, hora e local da estufagem ${p ? 'dos contratos abaixo' : 'do contrato abaixo'}, para retirarmos a amostra de embarque (SS) no armazém, ou combinarmos o envio dela ao nosso laboratório.`,
      send_ss: () => '',
    },
    sendToLab: (p) => `Favor enviar uma amostra de embarque (SS) de cada contêiner ${p ? 'dos contratos abaixo' : 'do contrato abaixo'} para o nosso laboratório:`,
    firstVessel: (d) => `O primeiro navio sai em ${d}.`,
    closing: {
      stuffing: 'Favor responder a este e-mail com a data, a hora e o endereço do armazém.',
      send_ss: 'Favor responder com a transportadora e o código de rastreio após o envio.',
    },
    signOff: 'Atenciosamente,\nWolthers & Associates',
  },
}

/** "1st" to "3rd" in the PT email too: the number is the same, only the noun differs. */
export const PT_ORDINAL = (n: number): string => `${n}º`
