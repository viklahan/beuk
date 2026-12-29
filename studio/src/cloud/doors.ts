/* Task 2 of the studio-2 cutover: the entry doors ?signin, ?signup and ?book=<uuid>.
   Mirrors 1.0's studioDoorFromUrl (client/index.html, "The landing page's doors") and its portalDoorBook. Rewritten, not
   lifted: 1.0's function reads the main script's own `cloud`, `portalDoorBook` and `portalSignInWork` lets, which have no
   lifted counterpart; it does only URL work and three calls into the shelf (openAuth, setAuthMode, cloudOpenBook, all
   lifted), so it is written here against those. The address is rewritten from location.pathname, so the doors work under
   any base path (/studio/ since the cutover; /next/ before it) with nothing hard-coded. */

import { setPendingAgoraComment } from '../agora/state';

type Fn = (...a: unknown[]) => unknown;
export type DoorApi = { openAuth: Fn; setAuthMode: Fn; cloudOpenBook: (id: string) => unknown };
export type DoorFacts = { available: boolean; user: unknown };

/** 1.0's test for a book id in ?book= (BEUK:portal). */
export const DOOR_BOOK = /^[0-9a-f-]{36}$/i;

/** ?then=<name> beside ?signin or ?signup: where the writer was going when they were asked to sign in. A name from this
 *  list, never an address, so a link can't use Beuk's sign-in to send anyone elsewhere. */
const RETURNS: ReadonlyMap<string, string> = new Map([
  ['ai-key', '/account#ai-key'],
  ['invite', '/account/invite'],
  ['access', '/account/access'],
]);
let returnTo: string | null = null;
/** The page to go on to after signing in, once: asking for it forgets it. */
export function takeDoorReturn(): string | null {
  const to = returnTo;
  returnTo = null;
  return to;
}

/** 1.0's studioDoorFromUrl. `settled` is 1.0's portalSignInWork (the sign-in work at boot, so the book opens after the
 *  reconcile and the bring offer settle); `clickAccount` is 1.0's $("btnAccount").click(). */
export function studioDoor(api: DoorApi, facts: DoorFacts, settled: Promise<unknown> | null, clickAccount: () => void, go: (to: string) => void = (to) => location.assign(to)): void {
  let door: 'register' | 'login' | 'book' | null = null;
  let bookId: string | null = null;
  let then: string | undefined;
  let bring = false;
  try {
    const q = new URLSearchParams(location.search);
    door = q.has('signup') ? 'register' : q.has('signin') ? 'login' : null;
    // BEUK:portal: the account page's "Open in the studio"
    const book = q.get('book');
    if (book !== null) {
      bookId = DOOR_BOOK.test(book) ? book : null;
      if (!door) door = 'book';
      // Agora Part 3: ?comment= beside ?book= (the "assigned to you" email): the Feedback panel opens at it
      const comment = q.get('comment');
      if (comment !== null) {
        q.delete('comment');
        if (bookId && DOOR_BOOK.test(comment)) setPendingAgoraComment(comment.toLowerCase());
      }
    }
    if (door) {
      then = RETURNS.get(q.get('then') ?? '');
      // from /old-fonts with a book (src/import/bring.ts): signed in, the studio offers it and the shelf stays closed
      bring = q.get('then') === 'bring';
      q.delete('then');
      q.delete('signup');
      q.delete('signin');
      q.delete('book');
      const rest = q.toString();
      history.replaceState(history.state, '', location.pathname + (rest ? '?' + rest : '') + location.hash);
    }
  } catch {
    door = null;
  }
  if (!door || !facts.available) return;
  if (door === 'book') {
    if (facts.user) {
      const id = bookId;
      if (id)
        Promise.resolve(settled)
          .catch(() => undefined)
          .then(() => api.cloudOpenBook(id));
    } else api.openAuth();
    return;
  }
  if (facts.user) {
    if (then) go(then);
    else if (!bring) clickAccount();
    return;
  }
  returnTo = then ?? null;
  api.openAuth();
  if (door === 'register') api.setAuthMode('register');
}
