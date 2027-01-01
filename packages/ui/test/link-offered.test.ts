/** The vehicles plugins offer (src/connection/offered.ts): among the endpoints while they have no link. */
import { expect, test } from 'vitest'
import { freeOffers, offerLink, useOfferedLinks } from '../src/connection/offered.ts'

test('an offered vehicle is an endpoint while it has no link, until it is taken back', () => {
  const back = offerLink({ id: 'p:1', name: 'My Radio', transport: { kind: 'udpcl', host: '127.0.0.1', port: 14575 }, at: '127.0.0.1:14575', getParams: true })
  const list = () => useOfferedLinks.getState().list
  expect(freeOffers(list(), []).map((o) => o.name)).toEqual(['My Radio'])
  // its link is open, or opening
  expect(freeOffers(list(), [{ kind: 'udpcl', label: 'UDP client 127.0.0.1:14575', state: 'open' }])).toEqual([])
  expect(freeOffers(list(), [], [{ label: 'My Radio' }])).toEqual([])
  // closed, or another's
  expect(freeOffers(list(), [{ kind: 'udpcl', label: 'UDP client 127.0.0.1:14575', state: 'closed' }, { kind: 'tcp', label: 'TCP 127.0.0.1:14575', state: 'open' }])).toHaveLength(1)
  back()
  expect(list()).toEqual([])
})
