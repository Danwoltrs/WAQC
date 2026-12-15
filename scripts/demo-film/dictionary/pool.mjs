// The invented world. Every company and person the film shows comes from here.
// Each role name and shipper name was checked by web search against real coffee
// businesses (see the README); re-check any name you add.

/** The four parties the story follows. */
export const ROLES = {
  buyer: 'Alder & Finch Coffee Roasters',
  importer: 'Kestrel Bay Trading',
  shipper: 'Serra do Vale Exportadora',
  producer: 'Fazenda Pedra Clara',
}

/**
 * The short (fantasy) names of the same four, where the system shows one.
 * The app labels companies by fantasy name wherever it has it.
 */
export const ROLE_SHORT = {
  buyer: 'Alder & Finch',
  importer: 'Kestrel Bay',
  shipper: 'Serra do Vale',
  producer: 'Pedra Clara',
}

/** A second importer, so charts and flows have more than one branch. */
export const SECOND_IMPORTER = 'Harrow & Lyle Imports'

/** The other shippers that appear in reports and ratings. */
export const OTHER_SHIPPERS = [
  'Exportadora Rio das Garças',
  'Cafés Monte Alvor',
  'Cooperativa Vale do Ipê',
  'Terra Roxa do Sul Comércio de Café',
  'Exportadora Campo Sereno',
  'Morro Dourado Coffee',
  'Exportadora Sete Colinas',
  'Ribeirão Claro Cafés',
  'Exportadora Santa Vitória do Cerrado',
  'Cafés Porto Sabiá',
  'Cooperativa Alto Jequitibá',
  'Exportadora Lagoa Serena',
]
