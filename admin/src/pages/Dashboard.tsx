import { useEffect, useState, type FormEvent } from 'react'
import { api, type Account, type Branch, type Menu, type Screen } from '../api'
import type { Lang } from '../i18n'
import { showBranchManagers } from '../features'
import { ResetPassword } from './Password'
import { ScreenAttach } from './ScreenAttach'
import { Banner, explain, formatSeen, Modal } from '../ui'

type View = 'business' | 'branch' | 'screen'
type PageThumb = { id: string; url: string; sortOrder: number; menuName?: string }
type BusinessInfo = { id: string; name: string; active: boolean; ownerEmail: string | null }
type Person = { id: string; name: string; email: string; role: string }

export function homePath(me: Account, businessId?: string): string {
  return me.role === 'SUPER_ADMIN' && businessId ? `/app/businesses/${businessId}` : '/app'
}

export function branchPath(me: Account, branchId: string, businessId?: string): string {
  return `${homePath(me, businessId)}/branches/${branchId}`
}

export function screenPath(me: Account, branchId: string, screenId: string, businessId?: string): string {
  return `${branchPath(me, branchId, businessId)}/screens/${screenId}`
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
  const [pages, setPages] = useState<PageThumb[]>([])
  const [error, setError] = useState<string | null>(null)
  const [notice, setNotice] = useState<string | null>(null)
  const [business, setBusiness] = useState<BusinessInfo | null>(null)
  const [users, setUsers] = useState<Person[]>([])
  const owner = me.role === 'OWNER' || (me.role === 'SUPER_ADMIN' && Boolean(businessId))
  const canAdd = owner || me.role === 'BRANCH_MANAGER'
  const base = homePath(me, businessId)
  const here = view === 'screen' && branchId && screenId
    ? screenPath(me, branchId, screenId, businessId)
    : view === 'branch' && branchId
      ? branchPath(me, branchId, businessId)
      : base

  function q(path: string): string {
    if (!businessId) return path
    const join = path.includes('?') ? '&' : '?'
    return `${path}${join}businessId=${encodeURIComponent(businessId)}`
  }
  function bodyOf(data: Record<string, unknown>): string {
    return JSON.stringify(businessId ? { ...data, businessId } : data)
  }
  function uploadTo(menuId: string, forBranch?: string): string {
    const params = new URLSearchParams()
    params.set('focus', 'pages')
    if (forBranch) params.set('branch', forBranch)
    params.set('from', forBranch ? branchPath(me, forBranch, businessId) : here)
    return `/app/menus/${menuId}?${params}`
  }

  async function load(): Promise<void> {
    if (me.role === 'SUPER_ADMIN' && !businessId) return
    const [screenBody, menuBody, branchBody] = await Promise.all([
      api<{ screens: Screen[] }>(q('/api/screens')),
      api<{ menus: Menu[] }>(q('/api/menus')),
      api<{ branches: Branch[] }>(q('/api/branches')),
    ])
    setScreens(screenBody.screens)
    setMenus(menuBody.menus)
    setBranches(branchBody.branches)
    const peopleBusiness = businessId || (me.role === 'OWNER' ? me.businessId ?? undefined : undefined)
    if (peopleBusiness && me.role !== 'BRANCH_MANAGER') {
      const jobs: Array<Promise<unknown>> = [api<{ users: Person[] }>(`/api/businesses/${peopleBusiness}/users`)]
      if (me.role === 'SUPER_ADMIN') jobs.unshift(api<{ businesses: BusinessInfo[] }>('/api/businesses'))
      const bodies = await Promise.all(jobs)
      if (me.role === 'SUPER_ADMIN') {
        const businessBody = bodies[0] as { businesses: BusinessInfo[] }
        setBusiness(businessBody.businesses.find((row) => row.id === businessId) ?? null)
        setUsers((bodies[1] as { users: Person[] }).users)
      } else {
        setUsers((bodies[0] as { users: Person[] }).users)
      }
    }
  }

  async function loadPages(id: string): Promise<void> {
    const body = await api<{ pages: PageThumb[] }>(`/api/screens/${id}/pages`)
    setPages(body.pages)
  }

  useEffect(() => {
    if (me.role === 'SUPER_ADMIN' && !businessId) {
      setError(t('noBusiness'))
      return
    }
    void load().catch((caught: unknown) => setError(explain(t, caught)))
    const timer = window.setInterval(() => {
      void load().catch(() => undefined)
    }, 15 * 60 * 1000)
    return () => window.clearInterval(timer)
  }, [businessId])

  const activeScreen = screens.find((screen) => screen.id === screenId)
  useEffect(() => {
    if (!activeScreen) return
    void loadPages(activeScreen.id).catch((caught: unknown) => setError(explain(t, caught)))
  }, [activeScreen?.id, activeScreen?.menuId])

  const title = business?.name || me.businessName || t('myBusiness')
  const branch = branches.find((row) => row.id === branchId)
  const crumbs = [
    me.role === 'SUPER_ADMIN' ? { label: t('businesses'), href: '/app/businesses' } : null,
    { label: title, href: base },
    branch ? { label: branch.name, href: branchPath(me, branch.id, businessId) } : null,
    activeScreen && view === 'screen' ? { label: activeScreen.name, href: here } : null,
  ].filter((crumb): crumb is { label: string; href: string } => Boolean(crumb))

  async function openUpload(forBranch?: string): Promise<void> {
    setError(null)
    try {
      const existing = menus.find((menu) => menu.mode === 'IMAGES')
      let menuId = existing?.id
      if (!menuId) {
        const created = await api<{ menu: Menu }>(q('/api/menus'), {
          method: 'POST',
          body: bodyOf({ name: 'Ekran görselleri', mode: 'IMAGES' }),
        })
        menuId = created.menu.id
      }
      go(uploadTo(menuId, forBranch))
    } catch (caught) {
      setError(explain(t, caught))
    }
  }

  return (
    <main className="wrap">
      <Crumbs crumbs={crumbs} go={go} />
      <Banner message={error} />
      {notice ? <div className="banner ok">{notice}</div> : null}
      {view === 'business' ? (
        <BusinessView
          me={me}
          t={t}
          go={go}
          owner={owner}
          title={title}
          business={business}
          branches={branches}
          screens={screens}
          menus={menus}
          users={users}
          businessId={businessId}
          q={q}
          bodyOf={bodyOf}
          reload={load}
          setError={setError}
          openUpload={openUpload}
        />
      ) : null}
      {view === 'branch' && branch ? (
        <BranchView
          me={me}
          t={t}
          lang={lang}
          go={go}
          owner={owner}
          canAdd={canAdd}
          branch={branch}
          screens={screens.filter((screen) => screen.branchId === branch.id)}
          menus={menus}
          branches={branches}
          businessId={businessId}
          q={q}
          bodyOf={bodyOf}
          reload={load}
          setError={setError}
          setNotice={setNotice}
          openUpload={() => void openUpload(branch.id)}
        />
      ) : null}
      {view === 'branch' && !branch && branches.length > 0 ? <p className="muted">{t('noBranch')}</p> : null}
      {view === 'screen' && activeScreen && branch ? (
        <ScreenView
          t={t}
          lang={lang}
          go={go}
          owner={owner}
          screen={activeScreen}
          pages={pages}
          menus={menus}
          branches={branches}
          back={branchPath(me, branch.id, businessId)}
          onPages={setPages}
          reload={async () => {
            await load()
            await loadPages(activeScreen.id)
          }}
          setError={setError}
          setNotice={setNotice}
          editPages={() => {
            if (activeScreen.menuId) go(uploadTo(activeScreen.menuId, branch.id))
            else void openUpload(branch.id)
          }}
        />
      ) : null}
    </main>
  )
}

function Crumbs({ crumbs, go }: { crumbs: Array<{ label: string; href: string }>; go: (to: string) => void }) {
  return (
    <nav className="crumbs" aria-label="breadcrumb">
      {crumbs.map((crumb, index) => (
        <span key={crumb.href} className="crumbs-item">
          {index > 0 ? <span aria-hidden="true"> / </span> : null}
          {index === crumbs.length - 1 ? (
            <span>{crumb.label}</span>
          ) : (
            <a
              href={crumb.href}
              onClick={(event) => {
                event.preventDefault()
                go(crumb.href)
              }}
            >
              {crumb.label}
            </a>
          )}
        </span>
      ))}
    </nav>
  )
}

function BusinessView({
  me,
  t,
  go,
  owner,
  title,
  business,
  branches,
  screens,
  menus,
  users,
  businessId,
  q,
  bodyOf,
  reload,
  setError,
  openUpload,
}: {
  me: Account
  t: (key: string) => string
  go: (to: string) => void
  owner: boolean
  title: string
  business: BusinessInfo | null
  branches: Branch[]
  screens: Screen[]
  menus: Menu[]
  users: Person[]
  businessId?: string
  q: (path: string) => string
  bodyOf: (data: Record<string, unknown>) => string
  reload: () => Promise<void>
  setError: (value: string | null) => void
  openUpload: (branchId?: string) => Promise<void>
}) {
  const [branchOpen, setBranchOpen] = useState(false)
  const active = business ? business.active : me.businessActive !== false
  const loose = screens.filter((screen) => !branches.some((branch) => branch.id === screen.branchId))
  const people = showBranchManagers ? users : users.filter((user) => user.role !== 'BRANCH_MANAGER')
  return (
    <>
      <div className="page-head">
        {owner ? (
          <button type="button" onClick={() => setBranchOpen(true)}>{t('addBranch')}</button>
        ) : null}
        <div>
        <h1>{title}</h1>
        <p className="muted">
          {active ? t('active') : t('paused')}
          {business?.ownerEmail ? ` · ${business.ownerEmail}` : ''}
        </p>
        </div>
      </div>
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
        <h2>{t('branches')}</h2>
        {branches.length === 0 ? <p className="muted">{t('noBranch')}</p> : null}
        {branches.map((branch) => {
          const count = screens.filter((screen) => screen.branchId === branch.id).length
          return (
            <button
              key={branch.id}
              type="button"
              className="step"
              onClick={() => go(branchPath(me, branch.id, businessId))}
            >
              <strong>{branch.name}</strong>
              <span className="meta">
                {branch.address ? `${branch.address} · ` : ''}
                {count} {t('screensCount')} · {branch.onlineCount} {t('onlineOf')}
              </span>
              <span className="go">{t('openBranch')}</span>
            </button>
          )
        })}
      </section>
      {owner && menus.length > 0 ? (
        <label className="card">
          {t('assignAll')}
          <select defaultValue="" onChange={(event) => {
            const menuId = event.target.value
            if (!menuId) return
            setError(null)
            void api(q('/api/branches/assign-all'), { method: 'POST', body: bodyOf({ menuId }) })
              .then(() => reload())
              .catch((caught: unknown) => setError(explain(t, caught)))
          }}>
            <option value="">{t('pickMenu')}</option>
            {menus.map((menu) => (
              <option key={menu.id} value={menu.id}>{menu.name}</option>
            ))}
          </select>
        </label>
      ) : null}
      {loose.length > 0 ? (
        <section className="grid">
          <h2>{t('looseScreens')}</h2>
          {loose.map((screen) => (
            <article className="card" key={screen.id}>
              <strong>{screen.name}</strong>
              <div className="id">{screen.publicId}</div>
              {owner ? (
                <label>
                  {t('moveBranch')}
                  <select
                    value={screen.branchId ?? ''}
                    onChange={(event) => {
                      void api(`/api/screens/${screen.id}`, {
                        method: 'PATCH',
                        body: JSON.stringify({ branchId: event.target.value }),
                      }).then(() => reload()).catch((caught: unknown) => setError(explain(t, caught)))
                    }}
                  >
                    <option value="">{t('pickBranch')}</option>
                    {branches.map((row) => (
                      <option key={row.id} value={row.id}>{row.name}</option>
                    ))}
                  </select>
                </label>
              ) : null}
            </article>
          ))}
        </section>
      ) : null}
      {me.role !== 'BRANCH_MANAGER' && people.length > 0 ? (
        <section className="grid">
          <h2>{t('users')}</h2>
          <div className="card">
            {people.map((user) => (
              <div className="row" key={user.id} style={{ justifyContent: 'space-between' }}>
                <span>{user.name}</span>
                <span className="meta">{user.email} · {user.role}</span>
                {user.role !== 'SUPER_ADMIN' && user.role !== 'BRANCH_MANAGER' && me.role === 'SUPER_ADMIN' ? (
                  <ResetPassword userId={user.id} t={t} onDone={reload} setError={setError} />
                ) : null}
                {showBranchManagers && user.role === 'BRANCH_MANAGER' && (me.role === 'SUPER_ADMIN' || me.role === 'OWNER') ? (
                  <ResetPassword userId={user.id} t={t} onDone={reload} setError={setError} />
                ) : null}
              </div>
            ))}
          </div>
        </section>
      ) : null}
      <section className="grid">
        <h2>{t('menus')}</h2>
        {owner ? (
          <button
            type="button"
            className="secondary"
            onClick={() => {
              const name = window.prompt(t('menuName'))
              if (!name?.trim()) return
              void api<{ menu: Menu }>(q('/api/menus'), {
                method: 'POST',
                body: bodyOf({ name: name.trim(), mode: 'TEMPLATE' }),
              })
                .then((body) => go(`/app/menus/${body.menu.id}?from=${encodeURIComponent(homePath(me, businessId))}`))
                .catch((caught: unknown) => setError(explain(t, caught)))
            }}
          >
            {t('newMenu')}
          </button>
        ) : null}
        {menus.length === 0 ? <p className="muted">{t('noMenus')}</p> : null}
        {menus.map((menu) => (
          <article className="card menu-card" key={menu.id}>
            <h2>{menu.name}</h2>
            <div className="meta">{menu.mode === 'IMAGES' ? t('menuTypeImages') : t('menuTypeTemplate')}</div>
            <div className="row">
              <button type="button" onClick={() => go(`/app/menus/${menu.id}?from=${encodeURIComponent(homePath(me, businessId))}`)}>
                {t('editMenu')}
              </button>
              <button
                type="button"
                className="danger"
                onClick={() => {
                  if (!window.confirm(t('deleteMenuConfirm'))) return
                  setError(null)
                  void api(`/api/menus/${menu.id}`, { method: 'DELETE' })
                    .then(() => reload())
                    .catch((caught: unknown) => setError(explain(t, caught)))
                }}
              >
                {t('deleteMenu')}
              </button>
            </div>
          </article>
        ))}
        <button type="button" className="block" onClick={() => void openUpload()}>
          {t('uploadMenu')}
        </button>
      </section>
    </>
  )
}

function displayMode(t: (key: string) => string, mode: string, pageCount: number, seconds: number): string {
  if (mode === 'TEMPLATE') return t('modeTemplate')
  if (pageCount <= 0) return t('showingNothing')
  if (pageCount === 1) return t('singlePage')
  return t('slideshowMode').replace('{n}', String(pageCount)).replace('{sec}', String(seconds || 10))
}

function PlaylistForm({
  screen,
  menus,
  pages,
  t,
  onSaved,
  setError,
  setNotice,
}: {
  screen: Screen
  menus: Menu[]
  pages: PageThumb[]
  t: (key: string) => string
  onSaved: () => Promise<void>
  setError: (value: string | null) => void
  setNotice: (value: string | null) => void
}) {
  const [picked, setPicked] = useState<string[]>(pages.map((page) => page.id))
  const [choices, setChoices] = useState<Array<PageThumb & { menuId: string; menuName: string }>>([])
  const [seconds, setSeconds] = useState(screen.slideshowIntervalSec || 10)

  useEffect(() => {
    setPicked(pages.map((page) => page.id))
  }, [pages.map((page) => page.id).join('|')])

  useEffect(() => {
    const imageMenus = menus.filter((menu) => menu.mode === 'IMAGES')
    void Promise.all(
      imageMenus.map(async (menu) => {
        const detail = await api<{ images: Array<{ id: string; url: string }> }>(`/api/menus/${menu.id}`)
        return detail.images.map((image) => ({
          id: image.id,
          url: image.url,
          sortOrder: 0,
          menuId: menu.id,
          menuName: menu.name,
        }))
      }),
    )
      .then((groups) => setChoices(groups.flat()))
      .catch((caught: unknown) => setError(explain(t, caught)))
  }, [menus.map((menu) => menu.id).join('|')])

  function toggle(id: string, on: boolean): void {
    setPicked(on ? [...picked, id] : picked.filter((row) => row !== id))
  }

  function toggleMenu(menuId: string, on: boolean): void {
    const ids = choices.filter((page) => page.menuId === menuId).map((page) => page.id)
    setPicked(on ? [...picked, ...ids.filter((id) => !picked.includes(id))] : picked.filter((id) => !ids.includes(id)))
  }

  const groups = [...new Set(choices.map((page) => page.menuId))]

  return (
    <div className="grid">
      <h2>{t('pickMenus')}</h2>
      {groups.map((menuId) => {
        const rows = choices.filter((page) => page.menuId === menuId)
        const allOn = rows.length > 0 && rows.every((page) => picked.includes(page.id))
        return (
          <div className="grid" key={menuId}>
            <label className="check">
              <input type="checkbox" checked={allOn} onChange={(event) => toggleMenu(menuId, event.target.checked)} />
              <strong>{rows[0]?.menuName}</strong>
            </label>
            {rows.map((page) => (
              <label className="check" key={page.id}>
                <input type="checkbox" checked={picked.includes(page.id)} onChange={(event) => toggle(page.id, event.target.checked)} />
                <img src={page.url} alt="" className="mini" />
              </label>
            ))}
          </div>
        )
      })}
      {picked.length > 1 ? (
        <>
          <div className="row">
            {picked.map((id, index) => {
              const page = choices.find((row) => row.id === id) ?? pages.find((row) => row.id === id)
              return (
                <span key={id} className="row">
                  <img src={page?.url ?? ''} alt="" className="mini" />
                  <button type="button" className="secondary" onClick={() => {
                    if (index === 0) return
                    const next = picked.slice()
                    const [item] = next.splice(index, 1)
                    if (!item) return
                    next.splice(index - 1, 0, item)
                    setPicked(next)
                  }}>{t('up')}</button>
                  <button type="button" className="secondary" onClick={() => {
                    if (index === picked.length - 1) return
                    const next = picked.slice()
                    const [item] = next.splice(index, 1)
                    if (!item) return
                    next.splice(index + 1, 0, item)
                    setPicked(next)
                  }}>{t('down')}</button>
                </span>
              )
            })}
          </div>
          <label>
            {t('slideshowScreen')}
            <input type="number" min={3} max={300} value={seconds || 10} onChange={(event) => setSeconds(Number(event.target.value) || 10)} />
          </label>
        </>
      ) : (
        <p className="muted">{picked.length === 1 ? t('singlePage') : t('showingNothing')}</p>
      )}
      <button
        type="button"
        onClick={() => {
          setError(null)
          void api(`/api/screens/${screen.id}/show`, {
            method: 'PUT',
            body: JSON.stringify({
              imageIds: picked,
              ...(picked.length > 1 ? { slideshowIntervalSec: seconds || 10 } : {}),
            }),
          })
            .then(() => {
              setNotice(displayMode(t, 'IMAGES', picked.length, seconds || 10))
              return onSaved()
            })
            .catch((caught: unknown) => setError(explain(t, caught)))
        }}
      >
        {t('save')}
      </button>
    </div>
  )
}

function BranchScreenCard({
  screen,
  menus,
  t,
  lang,
  onOpen,
  onSaved,
  setError,
  setNotice,
}: {
  screen: Screen
  menus: Menu[]
  t: (key: string) => string
  lang: Lang
  onOpen: () => void
  onSaved: () => Promise<void>
  setError: (value: string | null) => void
  setNotice: (value: string | null) => void
}) {
  const [pages, setPages] = useState<PageThumb[]>([])
  const [open, setOpen] = useState(false)
  const menu = menus.find((row) => row.id === screen.menuId)

  useEffect(() => {
    void api<{ pages: PageThumb[] }>(`/api/screens/${screen.id}/pages`)
      .then((body) => setPages(body.pages))
      .catch(() => setPages([]))
  }, [screen.id, screen.menuId])

  const modeText = displayMode(t, pages.length > 0 ? 'IMAGES' : menu?.mode ?? '', pages.length, screen.slideshowIntervalSec || 10)
  const menuNames = [...new Set(pages.map((page) => page.menuName).filter((name): name is string => Boolean(name)))]

  return (
    <article className="card screen-card">
      <div className="row" style={{ justifyContent: 'space-between' }}>
        <strong>{screen.name}</strong>
        <span className={screen.online ? 'pill on' : 'pill'}>{screen.online ? t('online') : t('offline')}</span>
      </div>
      <div className="id">{screen.publicId}</div>
      <div className="meta">{t('lastSeen')}: {formatSeen(screen.lastSeenAt, t('never'), lang)}</div>
      <p>{modeText}{menuNames.length > 0 ? ` · ${menuNames.join(', ')}` : menu ? ` · ${menu.name}` : ''}</p>
      {pages.length > 0 ? (
        <div className="row">
          {pages.map((page) => (
            <img key={page.id} src={page.url} alt="" className="mini" />
          ))}
        </div>
      ) : null}
      <div className="row">
        <button type="button" onClick={() => setOpen((value) => !value)}>{t('changeDisplay')}</button>
        <button type="button" className="secondary" onClick={onOpen}>{t('openScreen')}</button>
      </div>
      {open ? (
        <PlaylistForm
          screen={screen}
          menus={menus}
          pages={pages}
          t={t}
          setError={setError}
          setNotice={setNotice}
          onSaved={async () => {
            setOpen(false)
            await onSaved()
          }}
        />
      ) : null}
    </article>
  )
}

function BranchView({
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
  openUpload,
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
  branches: Branch[]
  businessId?: string
  q: (path: string) => string
  bodyOf: (data: Record<string, unknown>) => string
  reload: () => Promise<void>
  setError: (value: string | null) => void
  setNotice: (value: string | null) => void
  openUpload: () => void
}) {
  const [addOpen, setAddOpen] = useState(false)
  const menuChoices = [...menus].sort((left, right) => left.name.localeCompare(right.name, 'tr'))
  return (
    <>
      <div>
        <h1>{branch.name}</h1>
        <p className="muted">
          {branch.address ? `${branch.address} · ` : ''}
          {branch.onlineCount} {t('onlineOf')} · {branch.offlineCount} {t('offlineOf')}
        </p>
      </div>
      <button type="button" className="block" onClick={openUpload}>{t('uploadMenu')}</button>
      <label className="card">
        {t('assignBranch')}
        <select defaultValue="" onChange={(event) => {
          const menuId = event.target.value
          const select = event.target
          if (!menuId) return
          if (screens.length === 0) {
            setNotice(t('assignEffectNone'))
            select.value = ''
            return
          }
          setError(null)
          void api<{ updated: number; screens: Array<{ name: string; pageCount: number; slideshowIntervalSec: number; mode: string }> }>(
            q(`/api/branches/${branch.id}/assign`),
            { method: 'POST', body: bodyOf({ menuId }) },
          )
            .then((result) => {
              const lines = result.screens.map((row) => `${row.name}: ${displayMode(t, row.mode, row.pageCount, row.slideshowIntervalSec)}`)
              setNotice(`${t('assignEffectDone')} ${lines.join(', ')}`)
              select.value = ''
              return reload()
            })
            .catch((caught: unknown) => setError(explain(t, caught)))
        }}>
          <option value="">{t('pickMenu')}</option>
          {menuChoices.map((menu) => (
            <option key={menu.id} value={menu.id}>{menu.name}</option>
          ))}
        </select>
        {menuChoices.length === 0 ? <span className="muted">{t('noMenus')}</span> : null}
        {screens.length === 0 ? <span className="muted">{t('assignEffectNone')}</span> : null}
      </label>
      <section className="grid">
        <h2>{t('dashboard')}</h2>
        {screens.length === 0 ? (
          <div className="card grid">
            <strong>{t('noScreens')}</strong>
            <p className="muted">{t('emptyScreensHelp')}</p>
            {canAdd ? (
              <ScreenAttach
                t={t}
                businessId={businessId}
                branches={[{ id: branch.id, name: branch.name }]}
                preferredBranchId={branch.id}
                superAdmin={me.role === 'SUPER_ADMIN'}
                onAdded={() => {
                  setNotice(t('screenAdded'))
                  return reload()
                }}
                setError={setError}
              />
            ) : null}
          </div>
        ) : (
          screens.map((screen) => (
            <BranchScreenCard
              key={screen.id}
              screen={screen}
              menus={menus}
              t={t}
              lang={lang}
              onOpen={() => go(screenPath(me, branch.id, screen.id, businessId))}
              onSaved={reload}
              setError={setError}
              setNotice={setNotice}
            />
          ))
        )}
        {screens.length > 0 && canAdd ? (
          <button type="button" className="secondary" onClick={() => setAddOpen(true)}>{t('addScreen')}</button>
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
          <h2>{t('branch')}</h2>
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
                setError(null)
                void api(q(`/api/branches/${branch.id}`), { method: 'DELETE' })
                  .then(() => go(homePath(me, businessId)))
                  .catch((caught: unknown) => setError(explain(t, caught)))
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

function ScreenView({
  t,
  lang,
  go,
  owner,
  screen,
  pages,
  menus,
  branches,
  back,
  onPages,
  reload,
  setError,
  setNotice,
  editPages,
}: {
  t: (key: string) => string
  lang: Lang
  go: (to: string) => void
  owner: boolean
  screen: Screen
  pages: PageThumb[]
  menus: Menu[]
  branches: Branch[]
  back: string
  onPages: (pages: PageThumb[]) => void
  reload: () => Promise<void>
  setError: (value: string | null) => void
  setNotice: (value: string | null) => void
  editPages: () => void
}) {
  return (
    <>
      <div className="row" style={{ justifyContent: 'space-between' }}>
        <div>
          <h1>{screen.name}</h1>
          <p className="muted">
            <span className={screen.online ? 'pill on' : 'pill'}>{screen.online ? t('online') : t('offline')}</span>
            {' '}{screen.publicId} · {t('lastSeen')}: {formatSeen(screen.lastSeenAt, t('never'), lang)}
          </p>
        </div>
      </div>
      <button type="button" className="block" onClick={editPages}>{t('editPages')}</button>
      <form
        className="card grid"
        onSubmit={(event) => {
          event.preventDefault()
          const form = new FormData(event.currentTarget)
          setError(null)
          void api(`/api/screens/${screen.id}`, {
            method: 'PATCH',
            body: JSON.stringify({ name: String(form.get('name') || screen.name) }),
          })
            .then(() => reload())
            .catch((caught: unknown) => setError(explain(t, caught)))
        }}
      >
        <label>
          {t('screenName')}
          <input name="name" defaultValue={screen.name} required />
        </label>
        <button type="submit">{t('save')}</button>
      </form>
      <p className="muted">
        {displayMode(t, pages.length > 0 ? 'IMAGES' : '', pages.length, screen.slideshowIntervalSec || 10)}
      </p>
      {owner ? (
        <label className="card">
          {t('moveBranch')}
          <select
            value={screen.branchId ?? ''}
            onChange={(event) => {
              void api(`/api/screens/${screen.id}`, {
                method: 'PATCH',
                body: JSON.stringify({ branchId: event.target.value }),
              })
                .then(() => go(back.replace(/\/branches\/[^/]+$/, `/branches/${event.target.value}/screens/${screen.id}`)))
                .catch((caught: unknown) => setError(explain(t, caught)))
            }}
          >
            {branches.map((row) => (
              <option key={row.id} value={row.id}>{row.name}</option>
            ))}
          </select>
        </label>
      ) : null}
      <section className="card grid">
        <PlaylistForm
          screen={screen}
          menus={menus}
          pages={pages}
          t={t}
          setError={setError}
          setNotice={setNotice}
          onSaved={reload}
        />
        <h2>{t('screenPages')}</h2>
        {pages.length === 0 ? <p className="muted">{t('noPages')}</p> : null}
        {pages.map((page, index) => (
          <div className="thumb assign-page" key={page.id}>
            <img src={page.url} alt="" />
            <div className="row">
              <strong>{t('page')} {index + 1}</strong>
              <button
                type="button"
                className="secondary"
                onClick={() => {
                  if (index === 0) return
                  const next = pages.slice()
                  const [item] = next.splice(index, 1)
                  if (!item) return
                  next.splice(index - 1, 0, item)
                  onPages(next)
                  void api(`/api/screens/${screen.id}/pages/order`, {
                    method: 'PUT',
                    body: JSON.stringify({ ids: next.map((row) => row.id) }),
                  }).catch((caught: unknown) => setError(explain(t, caught)))
                }}
              >
                {t('up')}
              </button>
              <button
                type="button"
                className="secondary"
                onClick={() => {
                  if (index === pages.length - 1) return
                  const next = pages.slice()
                  const [item] = next.splice(index, 1)
                  if (!item) return
                  next.splice(index + 1, 0, item)
                  onPages(next)
                  void api(`/api/screens/${screen.id}/pages/order`, {
                    method: 'PUT',
                    body: JSON.stringify({ ids: next.map((row) => row.id) }),
                  }).catch((caught: unknown) => setError(explain(t, caught)))
                }}
              >
                {t('down')}
              </button>
            </div>
          </div>
        ))}
      </section>
      <form
        className="card grid"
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
        <h2>{t('newScreenPassword')}</h2>
        <p className="muted">{t('screenPasswordRule')}</p>
        <input name="password" inputMode="numeric" pattern="[0-9]{4}" maxLength={4} required placeholder="0000" />
        <input name="confirm" inputMode="numeric" pattern="[0-9]{4}" maxLength={4} required placeholder="0000" />
        <button type="submit">{t('setScreenPassword')}</button>
      </form>
      <button
        type="button"
        className="block"
        onClick={() => {
          setError(null)
          void api(`/api/screens/${screen.id}/show-code`, { method: 'POST' })
            .then(() => setNotice(t('codeOnTv')))
            .catch((caught: unknown) => setError(explain(t, caught)))
        }}
      >
        {t('showCodeOnTv')}
      </button>
      <button
        type="button"
        className="danger block"
        onClick={() => {
          if (!window.confirm(t('removeConfirm'))) return
          void api(`/api/screens/${screen.id}`, { method: 'DELETE' })
            .then(() => go(back))
            .catch((caught: unknown) => setError(explain(t, caught)))
        }}
      >
        {t('deleteScreen')}
      </button>
    </>
  )
}
