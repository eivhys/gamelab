import { hostSession, joinSession, newRoomCode, startTicker } from './session'
import { loadName } from './store'
import { localTransport, peerTransport } from './transport'
import { createUi, showMessage, showProblem } from './ui'

const root = document.createElement('div')
root.id = 'root'
document.body.append(root)

async function play() {
  // ?local connects tabs of this browser without a network, for development and tests.
  const params = new URLSearchParams(location.search)
  const transport = params.has('local') ? localTransport(Number(params.get('lag')) || 0) : peerTransport()
  const joining = location.hash.slice(1)
  const code = joining || newRoomCode()
  const name = loadName()
  addEventListener('hashchange', () => location.reload())
  // Going back from the arcade can restore this page as it was, but its room is gone.
  addEventListener('pageshow', (e) => e.persisted && location.reload())

  showMessage(root, joining ? 'Joining the room…' : 'Opening a room…')
  try {
    if (joining && !/^[a-z2-9]{10}$/.test(joining)) throw { why: 'not-found' }
    const session = joining ? await joinSession(transport, code, name) : await hostSession(transport, code, name, Math.random)
    addEventListener('pagehide', () => session.leave())
    addEventListener('beforeunload', (e) => {
      // Closing the host's tab ends the game for everyone.
      if (session.isHost && session.view().players.length > 1) e.preventDefault()
    })
    createUi(root, session, name, `${location.origin}${location.pathname}${location.search}#${code}`)
    startTicker((dt) => session.tick(dt))
  } catch (e) {
    transport.close()
    const why = (e as { why?: Parameters<typeof showProblem>[1] }).why
    if (!why) console.error(e)
    showProblem(root, why ?? 'failed')
  }
}
void play()
