import { useEffect, useRef, useState, type FormEvent } from 'react'
import { api, type Account, type Branch, type Menu, type Screen } from '../api'
import type { Lang } from '../i18n'
import { showBranchManagers } from '../features'
import { ResetPassword } from './Password'
import { ScreenAttach } from './ScreenAttach'
import { Banner, ConfirmDialog, Crumbs, explain, formatSeen, Modal } from '../ui'

type View = 'business' | 'branch' | 'screen' | 'menus' | 'settings'
type PageThumb = { id: string; url: string; sortOrder: number; menuName?: string }
type BusinessInfo = { id: string; name: string; active: boolean; ownerEmail: string | null }
type Person = { id: string; name: string; email: string; role: string }
type Choice = PageThumb & { menuId: string; menuName: string }
type Pending = { title: string; body: string; danger?: boolean; run: () => Promise<void> }

const UPLOADS_NAME = 'Ekran görselleri'

export function homePath(me: Account, businessId?: string): string {
  return me.role === 'SUPER_ADMIN' && businessId ? `/app/businesses/${businessId}` : '/app'
}

export function branchPath(me: Account, branchId: string, businessId?: string): string {
  return `${homePath(me, businessId)}/branches/${branchId}`
}

export function screenPath(me: Account, branchId: string, screenId: string, businessId?: string): string {
  return `${branchPath(me, branchId, businessId)}/screens/${screenId}`
}

export function menusPath(me: Account, businessId?: string): string {
  return `${homePath(me, businessId)}/menus`
}

export function settingsPath(me: Account, businessId?: string): string {
  return `${homePath(me, businessId)}/settings`
}

function fill(template: string, values: Record<string, string>): string {
  return Object.entries(values).reduce((text, [key, value]) => text.replaceAll(`{${key}}`, value), template)
}

export function Dashboard({
  me,
  t,
  lang,
  go,
  businessId,
  view = 'business',
  branchId,
  screenId,
}: {
  me: Account
  t: (key: string) => string
  lang: Lang
  go: (to: string) => void
  businessId?: string
  view?: View
  branchId?: string
  screenId?: string
}) {
  const [screens, setScreens] = useState<Screen[]>([])
  const [menus, setMenus] = useState<Menu[]>([])
  const [branches, setBranches] = useState<Branch[]>([])
  const [error, setError] = useState<string | null>(null)
  const [notice, setNotice] = useState<string | null>(null)
  const [business, setBusiness] = useState<BusinessInfo | null>(null)
  const [users, setUsers] = useState<Person[]>([])
  const [pending, setPending] = useState<Pending | null>(null)
  const [loaded, setLoaded] = useState(false)
  const owner = me.role === 'OWNER' || (me.role === 'SUPER_ADMIN' && Boolean(businessId))
  const canAdd = owner || me.role === 'BRANCH_MANAGER'
  const base = homePath(me, businessId)
  const branch = branches.find((row) => row.id === branchId)
  const activeScreen = screens.find((screen) => screen.id === screenId)

  function q(path: string): string {
    if (!businessId) return path
    const join = path.includes('?') ? '&' : '?'
    return `${path}${join}businessId=${encodeURIComponent(businessId)}`
  }
  function bodyOf(data: Record<string, unknown>): string {
    return JSON.stringify(businessId ? { ...data, businessId } : data)
  }

  async function load(): Promise<void> {
    if (me.role === 'SUPER_ADMIN' && !businessId) return
    const jobs: Array<Promise<void>> = []
    if (view === 'business' || view === 'branch' || view === 'screen') {
      jobs.push(
        api<{ branches: Branch[] }>(q('/api/branches')).then((body) => setBranches(body.branches)),
        api<{ screens: Screen[] }>(q('/api/screens')).then((body) => setScreens(body.screens)),
      )
    }
    if (view === 'branch' || view === 'menus' || view === 'screen') {
      const menuUrl = view === 'screen' ? q('/api/menus?images=1') : q('/api/menus')
      jobs.push(api<{ menus: Menu[] }>(menuUrl).then((body) => setMenus(body.menus)))
    }
    if (me.role === 'SUPER_ADMIN' && businessId) {
      jobs.push(
        api<{ businesses: BusinessInfo[] }>('/api/businesses').then((body) => {
          setBusiness(body.businesses.find((row) => row.id === businessId) ?? null)
        }),
      )
    }
    if (view === 'settings' && me.role !== 'BRANCH_MANAGER') {
      const peopleBusiness = businessId || me.businessId
      if (peopleBusiness) {
        jobs.push(
          api<{ users: Person[] }>(`/api/businesses/${peopleBusiness}/users`).then((body) => setUsers(body.users)),
        )
      }
    }
    await Promise.all(jobs)
  }

  useEffect(() => {
    if (me.role === 'SUPER_ADMIN' && !businessId) {
      setError(t('noBusiness'))
      return
    }
    setLoaded(false)
    void load()
      .then(() => setLoaded(true))
      .catch((caught: unknown) => setError(explain(t, caught)))
    const timer = window.setInterval(() => {
      void load().catch(() => undefined)
    }, 15 * 60 * 1000)
    return () => window.clearInterval(timer)
  }, [businessId, view, branchId, screenId])

  async function openUpload(): Promise<void> {
    setError(null)
    try {
      const existing = menus.find((menu) => menu.mode === 'IMAGES' && menu.name === UPLOADS_NAME) ?? menus.find((menu) => menu.mode === 'IMAGES')
      let menuId = existing?.id
      if (!menuId) {
        const created = await api<{ menu: Menu }>(q('/api/menus'), {
          method: 'POST',
          body: bodyOf({ name: UPLOADS_NAME, mode: 'IMAGES' }),
        })
        menuId = created.menu.id
      }
      go(`/app/menus/${menuId}?focus=pages&from=${encodeURIComponent(menusPath(me, businessId))}`)
    } catch (caught) {
      setError(explain(t, caught))
    }
  }

  const title = business?.name || me.businessName || t('myBusiness')
  const crumbs = crumbTrail({
    me,
    t,
    view,
    title,
    base,
    businessId,
    branch,
    activeScreen: view === 'screen' ? activeScreen : undefined,
  })

  function ask(next: Pending): void {
    setPending(next)
  }

  let page: View = view
  if (view === 'branch' && !branchId) page = 'business'
  return (
    <main className="wrap">
      <Crumbs crumbs={crumbs} go={go} />
      <Banner message={error} />
      {notice ? <div className="banner ok">{notice}</div> : null}
      {page === 'business' ? (
        <BusinessHome
          me={me}
          t={t}
          go={go}
          owner={owner}
          loaded={loaded}
          branches={branches}
          screens={screens}
          businessId={businessId}
          q={q}
          bodyOf={bodyOf}
          reload={load}
          setError={setError}
        />
      ) : null}
      {page === 'branch' && branch ? (
        <BranchHome
          me={me}
          t={t}
          lang={lang}
          go={go}
          owner={owner}
          canAdd={canAdd}
          branch={branch}
          screens={screens.filter((screen) => screen.branchId === branch.id)}
          menus={menus}
          businessId={businessId}
          q={q}
          bodyOf={bodyOf}
          reload={load}
          setError={setError}
          setNotice={setNotice}
          ask={ask}
        />
      ) : null}
      {page === 'branch' && !branch && branches.length > 0 ? <p className="muted">{t('noBranch')}</p> : null}
      {page === 'screen' && activeScreen ? (
        <ScreenDetail
          key={activeScreen.id}
          me={me}
          t={t}
          lang={lang}
          go={go}
          owner={owner}
          screen={activeScreen}
          menus={menus}
          branches={branches}
          businessId={businessId}
          reload={load}
          setError={setError}
          setNotice={setNotice}
          ask={ask}
        />
      ) : null}
      {page === 'menus' ? (
        <MenusLibrary
          me={me}
          t={t}
          go={go}
          owner={owner}
          loaded={loaded}
          menus={menus}
          businessId={businessId}
          q={q}
          bodyOf={bodyOf}
          setError={setError}
          openUpload={() => void openUpload()}
        />
      ) : null}
      {page === 'settings' ? (
        <SettingsHome
          me={me}
          t={t}
          title={title}
          business={business}
          users={users}
          loaded={loaded}
          reload={load}
          setError={setError}
        />
      ) : null}
      {pending ? (
        <ConfirmDialog
          title={pending.title}
          body={pending.body}
          confirmLabel={t('confirm')}
          cancelLabel={t('cancel')}
          danger={pending.danger}
          onClose={() => setPending(null)}
          onConfirm={() => {
            const run = pending.run
            setPending(null)
            void run().catch((caught: unknown) => setError(explain(t, caught)))
          }}
        />
      ) : null}
    </main>
  )
}

function crumbTrail({
  me,
  t,
  view,
  title,
  base,
  businessId,
  branch,
  activeScreen,
}: {
  me: Account
  t: (key: string) => string
  view: View
  title: string
  base: string
  businessId?: string
  branch?: Branch
  activeScreen?: Screen
}): Array<{ label: string; href: string }> {
  if (me.role === 'BRANCH_MANAGER') {
    const home = { label: branch?.name || t('branch'), href: '/app' }
    if (view === 'screen' && activeScreen && branch) {
      return [home, { label: activeScreen.name, href: screenPath(me, branch.id, activeScreen.id, businessId) }]
    }
    return [home]
  }
  const crumbs = [
    me.role === 'SUPER_ADMIN' ? { label: t('businesses'), href: '/app/businesses' } : null,
    me.role === 'SUPER_ADMIN' ? { label: title, href: base } : { label: t('navBranches'), href: base },
  ].filter((crumb): crumb is { label: string; href: string } => Boolean(crumb))
  if (view === 'menus') crumbs.push({ label: t('navMenus'), href: menusPath(me, businessId) })
  if (view === 'settings') crumbs.push({ label: t('navSettings'), href: settingsPath(me, businessId) })
  if ((view === 'branch' || view === 'screen') && branch) {
    crumbs.push({ label: branch.name, href: branchPath(me, branch.id, businessId) })
  }
  if (view === 'screen' && activeScreen && branch) {
    crumbs.push({ label: activeScreen.name, href: screenPath(me, branch.id, activeScreen.id, businessId) })
  }
  return crumbs
}

function Frame({
  orientation,
  fit,
  url,
}: {
  orientation: 'landscape' | 'portrait'
  fit: 'contain' | 'cover'
  url: string | null
}) {
  return (
    <div className={`frame ${orientation}`}>
      {url ? <img src={url} alt="" style={{ objectFit: fit }} /> : null}
    </div>
  )
}

function BusinessHome({
  me,
  t,
  go,
  owner,
  loaded,
  branches,
  screens,
  businessId,
  q,
  bodyOf,
  reload,
  setError,
}: {
  me: Account
  t: (key: string) => string
  go: (to: string) => void
  owner: boolean
  loaded: boolean
  branches: Branch[]
  screens: Screen[]
  businessId?: string
  q: (path: string) => string
  bodyOf: (data: Record<string, unknown>) => string
  reload: () => Promise<void>
  setError: (value: string | null) => void
}) {
  const [branchOpen, setBranchOpen] = useState(false)
  const loose = screens.filter((screen) => !branches.some((branch) => branch.id === screen.branchId))
  return (
    <>
      <h1>{t('navBranches')}</h1>
      <section className="square-grid">
        {branches.map((branch) => (
          <button
            key={branch.id}
            type="button"
            className="square-card"
            onClick={() => go(branchPath(me, branch.id, businessId))}
          >
            {branch.offlineCount > 0 ? (
              <span className="badge">{fill(t('offlineBadge'), { n: String(branch.offlineCount) })}</span>
            ) : null}
            <span className="thumb-well">
              <Frame orientation="landscape" fit="contain" url={branch.thumbnailUrl ?? null} />
            </span>
            <strong>{branch.name}</strong>
            <span className="meta">
              {branch.screenCount} {t('screensCount')} · {branch.onlineCount} {t('onlineOf')} · {branch.offlineCount} {t('offlineOf')}
            </span>
          </button>
        ))}
        {owner ? (
          <button type="button" className="square-card add-card" onClick={() => setBranchOpen(true)}>
            {t('addBranchCard')}
          </button>
        ) : null}
      </section>
      {loaded && branches.length === 0 ? <p className="muted">{t('noBranch')}</p> : null}
      {branchOpen && owner ? (
        <Modal title={t('addBranch')} closeLabel={t('close')} onClose={() => setBranchOpen(false)}>
          <form
            className="grid"
            onSubmit={(event) => {
              event.preventDefault()
              const formEl = event.currentTarget
              const form = new FormData(formEl)
              setError(null)
              void api(q('/api/branches'), {
                method: 'POST',
                body: bodyOf({ name: String(form.get('name') || ''), address: String(form.get('address') || '') }),
              })
                .then(() => {
                  formEl.reset()
                  setBranchOpen(false)
                  return reload()
                })
                .catch((caught: unknown) => setError(explain(t, caught)))
            }}
          >
            <p className="muted">{t('branchHelp')}</p>
            <label>
              {t('branchName')}
              <input name="name" required />
            </label>
            <label>
              {t('address')}
              <input name="address" />
            </label>
            <button type="submit" className="block">{t('addBranch')}</button>
          </form>
        </Modal>
      ) : null}
      {loose.length > 0 ? (
        <section className="grid">
          <h2>{t('looseScreens')}</h2>
          {loose.map((screen) => (
            <LooseScreen
              key={screen.id}
              screen={screen}
              branches={branches}
              t={t}
              owner={owner}
              reload={reload}
              setError={setError}
            />
          ))}
        </section>
      ) : null}
    </>
  )
}

function LooseScreen({
  screen,
  branches,
  t,
  owner,
  reload,
  setError,
}: {
  screen: Screen
  branches: Branch[]
  t: (key: string) => string
  owner: boolean
  reload: () => Promise<void>
  setError: (value: string | null) => void
}) {
  const [target, setTarget] = useState(branches[0]?.id ?? '')
  return (
    <article className="card">
      <strong>{screen.name}</strong>
      <div className="id">{screen.publicId}</div>
      {owner ? (
        <div className="row">
          <label>
            {t('moveBranch')}
            <select value={target} onChange={(event) => setTarget(event.target.value)}>
              {branches.map((row) => (
                <option key={row.id} value={row.id}>{row.name}</option>
              ))}
            </select>
          </label>
          <button
            type="button"
            onClick={() => {
              if (!target) return
              setError(null)
              void api(`/api/screens/${screen.id}`, {
                method: 'PATCH',
                body: JSON.stringify({ branchId: target }),
              })
                .then(() => reload())
                .catch((caught: unknown) => setError(explain(t, caught)))
            }}
          >
            {t('move')}
          </button>
        </div>
      ) : null}
    </article>
  )
}

function BranchHome({
  me,
  t,
  lang,
  go,
  owner,
  canAdd,
  branch,
  screens,
  menus,
  businessId,
  q,
  bodyOf,
  reload,
  setError,
  setNotice,
  ask,
}: {
  me: Account
  t: (key: string) => string
  lang: Lang
  go: (to: string) => void
  owner: boolean
  canAdd: boolean
  branch: Branch
  screens: Screen[]
  menus: Menu[]
  businessId?: string
  q: (path: string) => string
  bodyOf: (data: Record<string, unknown>) => string
  reload: () => Promise<void>
  setError: (value: string | null) => void
  setNotice: (value: string | null) => void
  ask: (pending: Pending) => void
}) {
  const [addOpen, setAddOpen] = useState(false)
  const [menuId, setMenuId] = useState('')
  const menuChoices = [...menus].sort((left, right) => left.name.localeCompare(right.name, 'tr'))
  const chosen = menuChoices.find((menu) => menu.id === menuId)
  return (
    <>
      <div>
        <h1>{branch.name}</h1>
        <p className="muted">
          {branch.address ? `${branch.address} · ` : ''}
          {branch.onlineCount} {t('onlineOf')} · {branch.offlineCount} {t('offlineOf')}
        </p>
      </div>
      <div className="card row assign-bar">
        <label>
          {t('assignBranch')}
          <select value={menuId} onChange={(event) => setMenuId(event.target.value)}>
            <option value="">{t('pickMenu')}</option>
            {menuChoices.map((menu) => (
              <option key={menu.id} value={menu.id}>{menu.name === UPLOADS_NAME ? t('uploadsFolder') : menu.name}</option>
            ))}
          </select>
        </label>
        <button
          type="button"
          disabled={!chosen || screens.length === 0}
          onClick={() => {
            if (!chosen) return
            ask({
              title: t('assignBranch'),
              body: fill(t('assignBranchConfirm'), { menu: chosen.name, n: String(screens.length) }),
              run: async () => {
                const result = await api<{
                  screens: Array<{ name: string; pageCount: number; slideshowIntervalSec: number; mode: string }>
                }>(q(`/api/branches/${branch.id}/assign`), { method: 'POST', body: bodyOf({ menuId: chosen.id }) })
                const lines = result.screens.map((row) => `${row.name}: ${displayMode(t, row.mode, row.pageCount, row.slideshowIntervalSec)}`)
                setNotice(`${t('assignEffectDone')} ${lines.join(', ')}`)
                setMenuId('')
                await reload()
              },
            })
          }}
        >
          {t('assign')}
        </button>
      </div>
      {menuChoices.length === 0 ? <p className="muted">{t('noMenus')}</p> : null}
      {screens.length === 0 ? <p className="muted">{t('assignEffectNone')}</p> : null}
      <section className="square-grid">
        {screens.map((screen) => (
          <button
            key={screen.id}
            type="button"
            className="square-card"
            onClick={() => go(screenPath(me, branch.id, screen.id, businessId))}
          >
            <span className="thumb-well">
              <Frame orientation={screen.orientation} fit={screen.fit || 'contain'} url={screen.thumbnailUrl ?? null} />
            </span>
            <strong>{screen.name}</strong>
            <span className="id">{screen.publicId}</span>
            <span className={screen.online ? 'pill on' : 'pill off'}>{screen.online ? t('online') : t('offline')}</span>
            <span className="meta">{t('lastSeen')}: {formatSeen(screen.lastSeenAt, t('never'), lang)}</span>
          </button>
        ))}
        {canAdd ? (
          <button type="button" className="square-card add-card" onClick={() => setAddOpen(true)}>
            {t('addScreenCard')}
          </button>
        ) : null}
      </section>
      {addOpen ? (
        <Modal title={t('addScreen')} closeLabel={t('close')} onClose={() => setAddOpen(false)}>
          <ScreenAttach
            t={t}
            businessId={businessId}
            branches={[{ id: branch.id, name: branch.name }]}
            preferredBranchId={branch.id}
            superAdmin={me.role === 'SUPER_ADMIN'}
            onAdded={() => {
              setAddOpen(false)
              setNotice(t('screenAdded'))
              return reload()
            }}
            setError={setError}
          />
        </Modal>
      ) : null}
      {owner ? (
        <form
          className="card grid"
          onSubmit={(event) => {
            event.preventDefault()
            const form = new FormData(event.currentTarget)
            setError(null)
            void api(q(`/api/branches/${branch.id}`), {
              method: 'PATCH',
              body: bodyOf({ name: String(form.get('name') || branch.name), address: String(form.get('address') || '') }),
            })
              .then(() => reload())
              .catch((caught: unknown) => setError(explain(t, caught)))
          }}
        >
          <h2 className="section-title">{t('branch')}</h2>
          <label>
            {t('branchName')}
            <input name="name" defaultValue={branch.name} required />
          </label>
          <label>
            {t('address')}
            <input name="address" defaultValue={branch.address} />
          </label>
          <div className="row">
            <button type="submit">{t('save')}</button>
            <button
              type="button"
              className="danger"
              onClick={() => {
                ask({
                  title: t('deleteBranch'),
                  body: fill(t('deleteBranchConfirm'), { name: branch.name }),
                  danger: true,
                  run: async () => {
                    await api(q(`/api/branches/${branch.id}`), { method: 'DELETE' })
                    go(homePath(me, businessId))
                  },
                })
              }}
            >
              {t('deleteBranch')}
            </button>
          </div>
        </form>
      ) : null}
      {showBranchManagers && owner ? (
        <form
          className="card grid"
          onSubmit={(event) => {
            event.preventDefault()
            const formEl = event.currentTarget
            const form = new FormData(formEl)
            setError(null)
            void api(q(`/api/branches/${branch.id}/managers`), {
              method: 'POST',
              body: bodyOf({
                name: String(form.get('name') || ''),
                email: String(form.get('email') || ''),
                password: String(form.get('password') || ''),
              }),
            })
              .then(() => {
                formEl.reset()
                setNotice(t('manager'))
              })
              .catch((caught: unknown) => setError(explain(t, caught)))
          }}
        >
          <h2>{t('manager')}</h2>
          <p className="muted">{t('managerHelp')}</p>
          <input name="name" placeholder={t('name')} required />
          <input name="email" type="email" placeholder={t('email')} required />
          <input name="password" type="text" placeholder={t('password')} minLength={8} required />
          <button type="submit">{t('manager')}</button>
        </form>
      ) : null}
    </>
  )
}

function displayMode(t: (key: string) => string, mode: string, pageCount: number, seconds: number): string {
  if (mode === 'TEMPLATE') return t('modeTemplate')
  if (pageCount <= 0) return t('showingNothing')
  if (pageCount === 1) return t('singlePage')
  return t('slideshowMode').replace('{n}', String(pageCount)).replace('{sec}', String(seconds || 10))
}

function ScreenDetail({
  me,
  t,
  lang,
  go,
  owner,
  screen,
  menus,
  branches,
  businessId,
  reload,
  setError,
  setNotice,
  ask,
}: {
  me: Account
  t: (key: string) => string
  lang: Lang
  go: (to: string) => void
  owner: boolean
  screen: Screen
  menus: Menu[]
  branches: Branch[]
  businessId?: string
  reload: () => Promise<void>
  setError: (value: string | null) => void
  setNotice: (value: string | null) => void
  ask: (pending: Pending) => void
}) {
  const [pages, setPages] = useState<PageThumb[]>([])
  const [picked, setPicked] = useState<PageThumb[]>([])
  const [seconds, setSeconds] = useState(screen.slideshowIntervalSec || 10)
  const [orientation, setOrientation] = useState(screen.orientation)
  const [fit, setFit] = useState<'contain' | 'cover'>(screen.fit || 'contain')
  const [name, setName] = useState(screen.name)
  const [moveTo, setMoveTo] = useState(screen.branchId ?? '')

  async function loadPages(): Promise<void> {
    const body = await api<{ pages: PageThumb[] }>(`/api/screens/${screen.id}/pages`)
    setPages(body.pages)
    setPicked(body.pages)
  }

  useEffect(() => {
    void loadPages().catch((caught: unknown) => setError(explain(t, caught)))
  }, [screen.id])

  const choices: Choice[] = menus.flatMap((menu) =>
    (menu.images ?? []).map((image) => ({
      id: image.id,
      url: image.url,
      sortOrder: 0,
      menuId: menu.id,
      menuName: menu.name === UPLOADS_NAME ? t('uploadsFolder') : menu.name,
    })),
  )
  const known = new Map<string, PageThumb>([...choices, ...pages].map((page) => [page.id, page]))
  const preview = picked[0]?.url ?? screen.thumbnailUrl ?? null
  const groups = [...new Set(choices.map((page) => page.menuName))]

  return (
    <>
      <div className="row" style={{ justifyContent: 'space-between' }}>
        <div>
          <h1>{screen.name}</h1>
          <p className="muted">
            <span className={screen.online ? 'pill on' : 'pill off'}>{screen.online ? t('online') : t('offline')}</span>
            {' '}<span className="id">{screen.publicId}</span>
            {' · '}{t('lastSeen')}: {formatSeen(screen.lastSeenAt, t('never'), lang)}
          </p>
        </div>
      </div>
      <section className="grid">
        <h2 className="section-title">{t('preview')}</h2>
        <div className="preview">
          <Frame orientation={orientation} fit={fit} url={preview} />
        </div>
      </section>
      <section className="card grid">
        <h2 className="section-title">{t('choosePages')}</h2>
        <p className="muted">{t('dragHint')}</p>
        {choices.length === 0 ? (
          <p className="muted">
            {t('noImagesYet')}{' '}
            {me.role === 'BRANCH_MANAGER' ? null : (
              <a
                href={menusPath(me, businessId)}
                onClick={(event) => {
                  event.preventDefault()
                  go(menusPath(me, businessId))
                }}
              >
                {t('openMenus')}
              </a>
            )}
          </p>
        ) : null}
        {groups.map((menuName) => (
          <div key={menuName} className="grid">
            <strong>{menuName}</strong>
            <div className="page-pool">
              {choices.filter((page) => page.menuName === menuName).map((page) => (
                <button
                  key={page.id}
                  type="button"
                  disabled={picked.some((row) => row.id === page.id)}
                  onClick={() => setPicked([...picked, page])}
                >
                  <img src={page.url} alt="" />
                  {t('addPage')}
                </button>
              ))}
            </div>
          </div>
        ))}
        <OrderList
          pages={picked.map((page) => known.get(page.id) ?? page)}
          removeLabel={t('removePage')}
          dragLabel={t('dragHint')}
          onChange={setPicked}
        />
        <label>
          {t('slideshowScreen')}
          <input type="number" min={3} max={300} value={seconds || 10} onChange={(event) => setSeconds(Number(event.target.value) || 10)} />
        </label>
        <button
          type="button"
          onClick={() => {
            setError(null)
            const imageIds = picked.map((page) => page.id)
            void api(`/api/screens/${screen.id}/show`, {
              method: 'PUT',
              body: JSON.stringify({
                imageIds,
                ...(imageIds.length > 1 ? { slideshowIntervalSec: seconds || 10 } : {}),
              }),
            })
              .then(() => api(`/api/screens/${screen.id}`, {
                method: 'PATCH',
                body: JSON.stringify({ slideshowIntervalSec: seconds || 10 }),
              }))
              .then(async () => {
                setNotice(displayMode(t, 'IMAGES', imageIds.length, seconds || 10))
                await loadPages()
                await reload()
              })
              .catch((caught: unknown) => setError(explain(t, caught)))
          }}
        >
          {t('savePages')}
        </button>
      </section>
      <section className="card grid">
        <h2 className="section-title">{t('display')}</h2>
        <label>
          {t('screenName')}
          <input value={name} onChange={(event) => setName(event.target.value)} required />
        </label>
        <label>
          {t('orientation')}
          <select value={orientation} onChange={(event) => setOrientation(event.target.value === 'portrait' ? 'portrait' : 'landscape')}>
            <option value="landscape">{t('landscape')}</option>
            <option value="portrait">{t('portrait')}</option>
          </select>
        </label>
        <label>
          {t('fit')}
          <select value={fit} onChange={(event) => setFit(event.target.value === 'cover' ? 'cover' : 'contain')}>
            <option value="contain">{t('fitContain')}</option>
            <option value="cover">{t('fitCover')}</option>
          </select>
        </label>
        <button
          type="button"
          onClick={() => {
            setError(null)
            void api(`/api/screens/${screen.id}`, {
              method: 'PATCH',
              body: JSON.stringify({ name, orientation, fit }),
            })
              .then(() => reload())
              .catch((caught: unknown) => setError(explain(t, caught)))
          }}
        >
          {t('saveDisplay')}
        </button>
      </section>
      <section className="card grid">
        <h2 className="section-title">{t('pairing')}</h2>
        <form
          className="grid"
          onSubmit={(event) => {
            event.preventDefault()
            const formEl = event.currentTarget
            const form = new FormData(formEl)
            const password = String(form.get('password') || '')
            const confirm = String(form.get('confirm') || '')
            if (password !== confirm) {
              setError(t('passwordMismatch'))
              return
            }
            setError(null)
            void api(`/api/screens/${screen.id}/password`, {
              method: 'POST',
              body: JSON.stringify({ password }),
            })
              .then(() => {
                formEl.reset()
                setNotice(t('passwordChanged'))
              })
              .catch((caught: unknown) => setError(explain(t, caught)))
          }}
        >
          <p className="muted">{t('screenPasswordRule')}</p>
          <input name="password" inputMode="numeric" pattern="[0-9]{4}" maxLength={4} required placeholder="0000" aria-label={t('newScreenPassword')} />
          <input name="confirm" inputMode="numeric" pattern="[0-9]{4}" maxLength={4} required placeholder="0000" aria-label={t('confirmPassword')} />
          <button type="submit">{t('setScreenPassword')}</button>
        </form>
        <button
          type="button"
          className="secondary"
          onClick={() => {
            setError(null)
            void api(`/api/screens/${screen.id}/show-code`, { method: 'POST' })
              .then(() => setNotice(t('codeOnTv')))
              .catch((caught: unknown) => setError(explain(t, caught)))
          }}
        >
          {t('showCodeOnTv')}
        </button>
        {owner ? (
          <div className="row">
            <label>
              {t('moveBranch')}
              <select value={moveTo} onChange={(event) => setMoveTo(event.target.value)}>
                {branches.map((row) => (
                  <option key={row.id} value={row.id}>{row.name}</option>
                ))}
              </select>
            </label>
            <button
              type="button"
              disabled={!moveTo || moveTo === screen.branchId}
              onClick={() => {
                setError(null)
                void api(`/api/screens/${screen.id}`, {
                  method: 'PATCH',
                  body: JSON.stringify({ branchId: moveTo }),
                })
                  .then(() => go(screenPath(me, moveTo, screen.id, businessId)))
                  .catch((caught: unknown) => setError(explain(t, caught)))
              }}
            >
              {t('move')}
            </button>
          </div>
        ) : null}
      </section>
      <button
        type="button"
        className="danger block"
        onClick={() => {
          ask({
            title: t('deleteScreen'),
            body: t('removeConfirm'),
            danger: true,
            run: async () => {
              await api(`/api/screens/${screen.id}`, { method: 'DELETE' })
              go(branchPath(me, screen.branchId || moveTo, businessId))
            },
          })
        }}
      >
        {t('deleteScreen')}
      </button>
    </>
  )
}

function OrderList({
  pages,
  removeLabel,
  dragLabel,
  onChange,
}: {
  pages: PageThumb[]
  removeLabel: string
  dragLabel: string
  onChange: (pages: PageThumb[]) => void
}) {
  const drag = useRef<{ index: number; y: number } | null>(null)
  const pagesRef = useRef(pages)
  pagesRef.current = pages

  function move(from: number, to: number): void {
    const current = pagesRef.current
    if (to < 0 || to >= current.length || from === to) return
    const next = current.slice()
    const [item] = next.splice(from, 1)
    if (!item) return
    next.splice(to, 0, item)
    pagesRef.current = next
    onChange(next)
  }

  return (
    <ol className="order-list">
      {pages.map((page, index) => (
        <li key={page.id}>
            <span
            className="handle"
            role="button"
            tabIndex={0}
            aria-label={dragLabel}
            onPointerDown={(event) => {
              event.currentTarget.setPointerCapture(event.pointerId)
              drag.current = { index, y: event.clientY }
            }}
            onPointerMove={(event) => {
              if (!drag.current) return
              const delta = event.clientY - drag.current.y
              if (Math.abs(delta) < 44) return
              const nextIndex = drag.current.index + (delta > 0 ? 1 : -1)
              move(drag.current.index, nextIndex)
              if (nextIndex >= 0 && nextIndex < pagesRef.current.length) {
                drag.current = { index: nextIndex, y: event.clientY }
              }
            }}
            onPointerUp={() => {
              drag.current = null
            }}
            onPointerCancel={() => {
              drag.current = null
            }}
          >
            ⋮⋮
          </span>
          <img src={page.url} alt="" />
          <span>{index + 1}</span>
          <button type="button" className="secondary" onClick={() => onChange(pages.filter((row) => row.id !== page.id))}>
            {removeLabel}
          </button>
        </li>
      ))}
    </ol>
  )
}

function MenusLibrary({
  me,
  t,
  go,
  owner,
  loaded,
  menus,
  businessId,
  q,
  bodyOf,
  setError,
  openUpload,
}: {
  me: Account
  t: (key: string) => string
  go: (to: string) => void
  owner: boolean
  loaded: boolean
  menus: Menu[]
  businessId?: string
  q: (path: string) => string
  bodyOf: (data: Record<string, unknown>) => string
  setError: (value: string | null) => void
  openUpload: () => void
}) {
  const [open, setOpen] = useState(false)
  const library = [...menus].sort((left, right) => {
    const leftUploads = left.mode === 'IMAGES' && left.name === UPLOADS_NAME ? 0 : 1
    const rightUploads = right.mode === 'IMAGES' && right.name === UPLOADS_NAME ? 0 : 1
    if (leftUploads !== rightUploads) return leftUploads - rightUploads
    return left.name.localeCompare(right.name, 'tr')
  })
  function openMenu(menu: Menu): void {
    const focus = menu.mode === 'IMAGES' ? '?focus=pages&' : '?'
    go(`/app/menus/${menu.id}${focus}from=${encodeURIComponent(menusPath(me, businessId))}`)
  }
  return (
    <>
      <div className="page-head">
        <h1>{t('navMenus')}</h1>
        {owner ? <button type="button" onClick={openUpload}>{t('uploadMenu')}</button> : null}
      </div>
      <p className="muted">{t('imagesFolderHint')}</p>
      <section className="square-grid">
        {library.map((menu) => {
          const uploads = menu.mode === 'IMAGES' && menu.name === UPLOADS_NAME
          const folder = menu.mode === 'IMAGES'
          return (
            <button key={menu.id} type="button" className="square-card" onClick={() => openMenu(menu)}>
              {folder ? (
                <span className="folder-previews">
                  {(menu.previewUrls ?? []).map((url) => (
                    <img key={url} src={url} alt="" />
                  ))}
                </span>
              ) : (
                <span className="thumb-well" />
              )}
              <strong>{uploads ? t('uploadsFolder') : menu.name}</strong>
              <span className="meta">
                {folder ? fill(t('imageCount'), { n: String(menu.imageCount ?? 0) }) : t('menuTypeTemplate')}
              </span>
            </button>
          )
        })}
        {owner ? (
          <button type="button" className="square-card add-card" onClick={() => setOpen(true)}>
            {t('newMenuCard')}
          </button>
        ) : null}
      </section>
      {loaded && library.length === 0 ? <p className="muted">{t('noMenus')}</p> : null}
      {open ? (
        <Modal title={t('newMenu')} closeLabel={t('close')} onClose={() => setOpen(false)}>
          <form
            className="grid"
            onSubmit={(event: FormEvent<HTMLFormElement>) => {
              event.preventDefault()
              const name = String(new FormData(event.currentTarget).get('name') || '').trim()
              if (!name) return
              setError(null)
              void api<{ menu: Menu }>(q('/api/menus'), {
                method: 'POST',
                body: bodyOf({ name, mode: 'TEMPLATE' }),
              })
                .then((body) => {
                  setOpen(false)
                  go(`/app/menus/${body.menu.id}?from=${encodeURIComponent(menusPath(me, businessId))}`)
                })
                .catch((caught: unknown) => setError(explain(t, caught)))
            }}
          >
            <label>
              {t('menuName')}
              <input name="name" required />
            </label>
            <button type="submit" className="block">{t('newMenu')}</button>
          </form>
        </Modal>
      ) : null}
    </>
  )
}

function SettingsHome({
  me,
  t,
  title,
  business,
  users,
  loaded,
  reload,
  setError,
}: {
  me: Account
  t: (key: string) => string
  title: string
  business: BusinessInfo | null
  users: Person[]
  loaded: boolean
  reload: () => Promise<void>
  setError: (value: string | null) => void
}) {
  const people = showBranchManagers ? users : users.filter((user) => user.role !== 'BRANCH_MANAGER')
  const active = business ? business.active : me.businessActive !== false
  return (
    <>
      <h1>{t('navSettings')}</h1>
      <p className="muted">
        {title}
        {' · '}
        {active ? t('active') : t('paused')}
        {business?.ownerEmail ? ` · ${business.ownerEmail}` : ''}
      </p>
      {me.role === 'SUPER_ADMIN' && business ? (
        <form
          className="card grid"
          onSubmit={(event) => {
            event.preventDefault()
            const form = new FormData(event.currentTarget)
            setError(null)
            void api(`/api/businesses/${business.id}`, {
              method: 'PATCH',
              body: JSON.stringify({ name: String(form.get('name') || business.name) }),
            })
              .then(() => reload())
              .catch((caught: unknown) => setError(explain(t, caught)))
          }}
        >
          <h2>{t('businessSettings')}</h2>
          <label>
            {t('businessName')}
            <input name="name" defaultValue={business.name} required />
          </label>
          <div className="row">
            <button type="submit" className="block">{t('renameBusiness')}</button>
            <button
              type="button"
              className="secondary"
              onClick={() => {
                void api(`/api/businesses/${business.id}`, {
                  method: 'PATCH',
                  body: JSON.stringify({ active: !business.active }),
                })
                  .then(() => reload())
                  .catch((caught: unknown) => setError(explain(t, caught)))
              }}
            >
              {business.active ? t('disable') : t('enable')}
            </button>
          </div>
        </form>
      ) : null}
      <section className="grid">
        <h2>{t('users')}</h2>
        {loaded ? <div className="card">
          {people.map((user) => (
            <div className="row" key={user.id} style={{ justifyContent: 'space-between' }}>
              <span>{user.name}</span>
              <span className="meta">{user.email} · {user.role}</span>
              {user.role !== 'SUPER_ADMIN' && user.role !== 'BRANCH_MANAGER' && me.role === 'SUPER_ADMIN' ? (
                <ResetPassword userId={user.id} t={t} onDone={() => void reload()} setError={setError} />
              ) : null}
              {showBranchManagers && user.role === 'BRANCH_MANAGER' && (me.role === 'SUPER_ADMIN' || me.role === 'OWNER') ? (
                <ResetPassword userId={user.id} t={t} onDone={() => void reload()} setError={setError} />
              ) : null}
            </div>
          ))}
        </div> : null}
      </section>
    </>
  )
}
