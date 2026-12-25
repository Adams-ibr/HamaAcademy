export const tabs = ['Home', 'Courses', 'Learning', 'Profile'] as const
export const tools = ['Updates', 'Assignments', 'Assessments', 'Calendar', 'Certificates', 'Messages', 'Community', 'Wishlist', 'Cart', 'Orders'] as const
export type Page = typeof tabs[number] | typeof tools[number] | 'Sign in' | 'Teaching'
export type Route =
  | { name: Page }
  | { name: 'Course' | 'Contents' | 'Chat'; id: string }
  /** `attempt` is the one that was running when the list was drawn. It may be over by now. */
  | { name: 'Quiz'; id: string; attempt?: string }
  | { name: 'Lesson'; id: string; lesson: string }
  | { name: 'Checkout'; ids: string[] }
export type Go = (to: Page | Route) => void

export type Entry = { key: number; route: Route }
/** The first entry is always a tab. `notice` is shown once, above the screen it was sent to. */
export type Nav = { stack: Entry[]; next: number; notice: string }
export type NavAction =
  | { type: 'go'; to: Page | Route }
  | { type: 'back' }
  | { type: 'reset'; tab: typeof tabs[number]; routes?: Route[]; notice?: string }
  | { type: 'signedIn' }
  | { type: 'expired'; notice: string }
  | { type: 'dismiss' }

export const start: Nav = { stack: [{ key: 0, route: { name: 'Home' } }], next: 1, notice: '' }
export const isTab = (name: string): name is typeof tabs[number] => (tabs as readonly string[]).includes(name)
export const top = (nav: Nav) => nav.stack[nav.stack.length - 1].route
export const canGoBack = (nav: Nav) => nav.stack.length > 1 || top(nav).name !== 'Home'

/** Lessons of one course share a screen, so moving between them replaces the lesson instead of stacking up. */
const place = (route: Route) => `${route.name}:${'id' in route ? route.id : ''}`

export function navigate(nav: Nav, action: NavAction): Nav {
  const reset = (routes: Route[], notice = ''): Nav => ({
    stack: routes.map((route, i) => ({ key: nav.next + i, route })), next: nav.next + routes.length, notice
  })
  switch (action.type) {
    case 'go': {
      const to: Route = typeof action.to === 'string' ? { name: action.to } : action.to
      // Opening a screen that is already underneath returns to it, so Back never visits it twice.
      const index = nav.stack.findIndex(entry => place(entry.route) === place(to))
      if (index >= 0) return { ...nav, notice: '', stack: [...nav.stack.slice(0, index), { key: nav.stack[index].key, route: to }] }
      if (isTab(to.name)) return reset([to])
      return { stack: [...nav.stack, { key: nav.next, route: to }], next: nav.next + 1, notice: '' }
    }
    case 'back':
      if (nav.stack.length > 1) return { ...nav, notice: '', stack: nav.stack.slice(0, -1) }
      return canGoBack(nav) ? reset([{ name: 'Home' }]) : nav
    case 'reset': return reset([{ name: action.tab }, ...(action.routes ?? [])], action.notice)
    // The course a guest was looking at is right underneath.
    case 'signedIn': return { ...nav, notice: '', stack: nav.stack.filter(entry => entry.route.name !== 'Sign in') }
    case 'expired': return { ...nav, notice: action.notice }
    case 'dismiss': return { ...nav, notice: '' }
  }
}
