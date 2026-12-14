import { useEffect, useState, type FormEvent } from 'react'
import { api, centsToInput, type Account, type Branch, type Menu, type MenuImage, type MenuItem, type Screen } from '../api'
import { pagesOf } from '../raster'
import { ScreenAttach } from './ScreenAttach'
import { Banner, ConfirmDialog, Crumbs, explain } from '../ui'

type AssignScreen = { id: string; name: string; publicId: string; branchId: string | null; branchName?: string | null }
type Detail = { menu: Menu; images: MenuImage[]; items: MenuItem[]; screenCount: number; screens: AssignScreen[] }

export function MenuEditor({
  menuId,
  t,
  go,
  backTo,
  screen,
  role,
}: {
  menuId: string
  t: (key: string) => string
  go: (to: string) => void
  backTo: string
  screen?: Screen
  role?: Account['role']
}) {
  const [detail, setDetail] = useState<Detail | null>(null)
  const [error, setError] = useState<string | null>(null)
  const [drafts, setDrafts] = useState<Record<string, { category: string; name: string; description: string; price: string; available: boolean }>>({})
  const [picks, setPicks] = useState<Record<string, string[]>>({})
  const [dragOver, setDragOver] = useState(false)
  const [confirmDelete, setConfirmDelete] = useState(false)
  const [mode, setMode] = useState<'IMAGES' | 'TEMPLATE'>('TEMPLATE')
  const [branches, setBranches] = useState<Branch[]>([])
  const branchId = new URLSearchParams(window.location.search).get('branch') || ''
  const focusPages = new URLSearchParams(window.location.search).get('focus') === 'pages'

  async function load(): Promise<void> {
    const body = await api<Detail>(`/api/menus/${menuId}`)
    setDetail(body)
    const next: typeof drafts = {}
    for (const item of body.items) {
      next[item.id] = {
        category: item.category,
        name: item.name,
        description: item.description,
        price: centsToInput(item.priceCents),
        available: item.available,
      }
    }
    setDrafts(next)
    const chosen: Record<string, string[]> = {}
    for (const image of body.images) chosen[image.id] = image.screenIds ?? []
    setPicks(chosen)
    setMode(body.menu.mode)
    if (body.menu.businessId && role) {
      const listed = await api<{ branches: Branch[] }>(`/api/branches?businessId=${encodeURIComponent(body.menu.businessId)}`)
      setBranches(listed.branches)
    }
  }

  useEffect(() => {
    void load().catch((caught: unknown) => setError(explain(t, caught)))
  }, [menuId])

  async function saveMenu(event: FormEvent<HTMLFormElement>): Promise<void> {
    event.preventDefault()
    if (!detail) return
    const form = new FormData(event.currentTarget)
    setError(null)
    try {
      const chosen = form.get('mode') === 'IMAGES' ? 'IMAGES' : 'TEMPLATE'
      const payload: Record<string, unknown> = {
        name: String(form.get('name') || detail.menu.name),
        mode: chosen,
      }
      if (chosen === 'TEMPLATE') {
        payload.title = String(form.get('title') || '')
        payload.currency = String(form.get('currency') || detail.menu.currency)
        payload.showQr = form.get('showQr') === 'on'
        payload.accentColor = String(form.get('accentColor') || detail.menu.accentColor)
        payload.backgroundColor = String(form.get('backgroundColor') || detail.menu.backgroundColor)
        payload.textColor = String(form.get('textColor') || detail.menu.textColor)
      }
      await api(`/api/menus/${menuId}`, {
        method: 'PATCH',
        body: JSON.stringify(payload),
      })
      if (screen) {
        await api(`/api/screens/${screen.id}`, {
          method: 'PATCH',
          body: JSON.stringify({
            name: String(form.get('screenName') || screen.name),
            orientation: String(form.get('orientation') || screen.orientation),
            fit: String(form.get('fit') || screen.fit || 'contain'),
          }),
        })
      }
      await load()
    } catch (caught) {
      setError(explain(t, caught))
    }
  }

  async function addItem(event: FormEvent<HTMLFormElement>): Promise<void> {
    event.preventDefault()
    const formEl = event.currentTarget
    const form = new FormData(formEl)
    setError(null)
    try {
      await api(`/api/menus/${menuId}/items`, {
        method: 'POST',
        body: JSON.stringify({
          category: String(form.get('category') || ''),
          name: String(form.get('name') || ''),
          description: String(form.get('description') || ''),
          price: String(form.get('price') || '0'),
          available: true,
        }),
      })
      formEl.reset()
      await load()
    } catch (caught) {
      setError(explain(t, caught))
    }
  }

  async function saveItem(id: string): Promise<void> {
    const draft = drafts[id]
    if (!draft) return
    setError(null)
    try {
      await api(`/api/menus/${menuId}/items/${id}`, {
        method: 'PATCH',
        body: JSON.stringify({
          category: draft.category,
          name: draft.name,
          description: draft.description,
          price: draft.price,
          available: draft.available,
        }),
      })
      await load()
    } catch (caught) {
      setError(explain(t, caught))
    }
  }

  async function removeItem(id: string): Promise<void> {
    await api(`/api/menus/${menuId}/items/${id}`, { method: 'DELETE' })
    await load()
  }

  async function order(kind: 'items' | 'images', ids: string[]): Promise<void> {
    await api(`/api/menus/${menuId}/${kind}/order`, { method: 'POST', body: JSON.stringify({ ids }) })
    await load()
  }

  function move(kind: 'items' | 'images', ids: string[], index: number, direction: -1 | 1): void {
    const next = ids.slice()
    const target = index + direction
    const current = next[index]
    const swap = next[target]
    if (current === undefined || swap === undefined) return
    next[index] = swap
    next[target] = current
    void order(kind, next)
  }

  async function uploadMany(files: File[]): Promise<void> {
    if (files.length === 0) return
    setError(null)
    try {
      for (const file of files) {
        const pages = await pagesOf(file)
        for (const page of pages) {
          const form = new FormData()
          form.set('file', page)
          await api(`/api/menus/${menuId}/images`, { method: 'POST', body: form })
        }
      }
      if (detail?.menu.mode !== 'IMAGES') {
        await api(`/api/menus/${menuId}`, { method: 'PATCH', body: JSON.stringify({ mode: 'IMAGES', showQr: false }) })
      }
      await load()
    } catch (caught) {
      setError(explain(t, caught))
    }
  }

  async function upload(file: File, imageId?: string): Promise<void> {
    setError(null)
    try {
      const pages = imageId ? [file] : await pagesOf(file)
      for (const page of pages) {
        const form = new FormData()
        form.set('file', page)
        const path = imageId ? `/api/menus/${menuId}/images/${imageId}/replace` : `/api/menus/${menuId}/images`
        await api(path, { method: 'POST', body: form })
      }
      if (!imageId && detail?.menu.mode !== 'IMAGES') {
        await api(`/api/menus/${menuId}`, { method: 'PATCH', body: JSON.stringify({ mode: 'IMAGES', showQr: false }) })
      }
      await load()
    } catch (caught) {
      setError(explain(t, caught))
    }
  }

  if (!detail) {
    return (
      <main className="wrap">
        <Banner message={error} />
        <p>{t('loading')}</p>
      </main>
    )
  }

  const { menu, items, images, screenCount } = detail
  return (
    <main className="wrap">
      <Crumbs crumbs={[{ label: t('back'), href: backTo }, { label: screen ? screen.name : menu.name, href: `/app/menus/${menuId}` }]} go={go} />
      <div className="row">
        <button type="button" className="secondary" onClick={() => go(backTo)}>
          {t('back')}
        </button>
        <button type="button" className="danger" onClick={() => setConfirmDelete(true)}>
          {t('deleteMenu')}
        </button>
        <div>
          <h1>{screen ? screen.name : menu.name}</h1>
          <p className="muted">{menu.mode === 'IMAGES' ? t('menuTypeImages') : t('menuTypeTemplate')}</p>
        </div>
      </div>
      <Banner message={error} />
      {screenCount > 1 ? <p className="banner">{t('sharedMenu')}</p> : null}
      <form className="card grid" key={`${menu.updatedAt}-${mode}`} onSubmit={(event) => void saveMenu(event)}>
        {screen ? (
          <div className="grid two">
            <label>
              {t('screenName')}
              <input name="screenName" defaultValue={screen.name} />
            </label>
            <label>
              {t('orientation')}
              <select name="orientation" defaultValue={screen.orientation}>
                <option value="landscape">{t('landscape')}</option>
                <option value="portrait">{t('portrait')}</option>
              </select>
            </label>
            <label>
              {t('fit')}
              <select name="fit" defaultValue={screen.fit || 'contain'}>
                <option value="contain">{t('fitContain')}</option>
                <option value="cover">{t('fitCover')}</option>
              </select>
            </label>
          </div>
        ) : null}
        <label>
          {t('menuName')}
          <input name="name" defaultValue={menu.name} required />
        </label>
        <label>
          {t('modeImages')} / {t('modeTemplate')}
          <select
            name="mode"
            value={mode}
            onChange={(event) => setMode(event.target.value === 'IMAGES' ? 'IMAGES' : 'TEMPLATE')}
          >
            <option value="TEMPLATE">{t('modeTemplate')}</option>
            <option value="IMAGES">{t('menuTypeImages')}</option>
          </select>
        </label>
        {mode === 'TEMPLATE' ? (
          <>
            <label>
              {t('title')}
              <input name="title" defaultValue={menu.title} />
            </label>
            <div className="grid two">
              <label>
                {t('currency')}
                <input name="currency" defaultValue={menu.currency} />
              </label>
              <label className="check">
                <input name="showQr" type="checkbox" defaultChecked={menu.showQr} />
                {t('showQr')}
              </label>
            </div>
            <div className="grid two">
              <label>
                {t('accentColor')}
                <input name="accentColor" type="color" defaultValue={menu.accentColor} />
              </label>
              <label>
                {t('backgroundColor')}
                <input name="backgroundColor" type="color" defaultValue={menu.backgroundColor} />
              </label>
            </div>
            <label>
              {t('textColorLabel')}
              <input name="textColor" type="color" defaultValue={menu.textColor} />
            </label>
          </>
        ) : null}
        <button type="submit">{t('save')}</button>
      </form>

      {mode === 'TEMPLATE' && !focusPages ? (
        <section className="card grid">
          <h2>{t('modeTemplate')}</h2>
          <p className="muted">{t('itemsHelp')}</p>
          <form className="grid" onSubmit={(event) => void addItem(event)}>
            <div className="grid two">
              <label>
                {t('category')}
                <input name="category" />
              </label>
              <label>
                {t('itemName')}
                <input name="name" data-testid="item-name" required />
              </label>
            </div>
            <div className="grid two">
              <label>
                {t('description')}
                <input name="description" />
              </label>
              <label>
                {t('price')}
                <input name="price" data-testid="item-price" required placeholder="95,00" />
              </label>
            </div>
            <button type="submit" data-testid="add-item">
              {t('addItem')}
            </button>
          </form>
          {items.map((item, index) => {
            const draft = drafts[item.id]
            if (!draft) return null
            return (
              <div className="item-row" key={item.id}>
                <div className="grid two">
                  <input
                    aria-label={t('category')}
                    value={draft.category}
                    onChange={(event) => setDrafts({ ...drafts, [item.id]: { ...draft, category: event.target.value } })}
                  />
                  <input
                    aria-label={t('itemName')}
                    value={draft.name}
                    onChange={(event) => setDrafts({ ...drafts, [item.id]: { ...draft, name: event.target.value } })}
                  />
                </div>
                <div className="grid two">
                  <input
                    aria-label={t('description')}
                    value={draft.description}
                    onChange={(event) => setDrafts({ ...drafts, [item.id]: { ...draft, description: event.target.value } })}
                  />
                  <input
                    aria-label={t('price')}
                    value={draft.price}
                    onChange={(event) => setDrafts({ ...drafts, [item.id]: { ...draft, price: event.target.value } })}
                  />
                </div>
                <div className="row">
                  <label className="check">
                    <input
                      type="checkbox"
                      checked={draft.available}
                      onChange={(event) => setDrafts({ ...drafts, [item.id]: { ...draft, available: event.target.checked } })}
                    />
                    {t('available')}
                  </label>
                  <button type="button" onClick={() => void saveItem(item.id)}>
                    {t('save')}
                  </button>
                  <button type="button" className="secondary" onClick={() => move('items', items.map((row) => row.id), index, -1)}>
                    {t('up')}
                  </button>
                  <button type="button" className="secondary" onClick={() => move('items', items.map((row) => row.id), index, 1)}>
                    {t('down')}
                  </button>
                  <button type="button" className="danger" onClick={() => void removeItem(item.id)}>
                    {t('delete')}
                  </button>
                </div>
              </div>
            )
          })}
        </section>
      ) : null}
      <section className="card grid" data-testid="menu-pages">
          <h2>{t('addPdfJpg')}</h2>
          <p className="muted">{t('imagesHelp')}</p>
          <div
            className={dragOver ? 'drop over' : 'drop'}
            onDragOver={(event) => {
              event.preventDefault()
              setDragOver(true)
            }}
            onDragLeave={() => setDragOver(false)}
            onDrop={(event) => {
              event.preventDefault()
              setDragOver(false)
              void uploadMany([...event.dataTransfer.files])
            }}
          >
            <strong>{t('addPdfJpg')}</strong>
            <p className="muted">{t('dropPages')}</p>
            <label className="btn">
              {t('addPdfJpg')}
              <input
                type="file"
                accept="image/jpeg,.jpg,.jpeg,.png,application/pdf,.pdf"
                multiple
                hidden
                data-testid="add-pages"
                onChange={(event) => {
                  const files = [...(event.target.files ?? [])]
                  if (files.length > 0) void uploadMany(files)
                  event.target.value = ''
                }}
              />
            </label>
          </div>
          {screen ? <h2>{t('assignPages')}</h2> : <p className="muted">{t('imagesFolderHint')}</p>}
          {screen ? <p className="muted">{t('assignPagesHelp')}</p> : null}
          {screen && detail.screens.length === 0 ? (
            <div className="grid">
              <p className="muted">{t('noScreensForAssign')}</p>
              {role ? (
                <ScreenAttach
                  t={t}
                  businessId={detail.menu.businessId ?? undefined}
                  branches={branches}
                  preferredBranchId={branchId || undefined}
                  superAdmin={role === 'SUPER_ADMIN'}
                  onAdded={() => load()}
                  setError={setError}
                />
              ) : null}
            </div>
          ) : null}
          <div className="thumbs">
            {images.map((image, index) => (
              <div className="thumb assign-page" key={image.id} data-testid="menu-page">
                <img src={image.url} alt="" />
                <div className="grid">
                  <strong>
                    {t('page')} {index + 1}
                  </strong>
                  {screen ? (
                  <div className="grid">
                    {screenGroups(detail.screens).map((group) => (
                      <div className="grid" key={group.key}>
                        <strong>{group.name}</strong>
                        {group.screens.map((row) => (
                          <label className="check" key={row.id}>
                            <input
                              type="checkbox"
                              checked={(picks[image.id] ?? []).includes(row.id)}
                              onChange={(event) => {
                                const current = picks[image.id] ?? []
                                const next = event.target.checked
                                  ? [...current, row.id]
                                  : current.filter((id) => id !== row.id)
                                setPicks({ ...picks, [image.id]: next })
                              }}
                            />
                            {row.name}
                            <span className="meta">{row.publicId}</span>
                          </label>
                        ))}
                      </div>
                    ))}
                  </div>
                  ) : null}
                <div className="row">
                  <button type="button" className="secondary" onClick={() => move('images', images.map((row) => row.id), index, -1)}>
                    {t('up')}
                  </button>
                  <button type="button" className="secondary" onClick={() => move('images', images.map((row) => row.id), index, 1)}>
                    {t('down')}
                  </button>
                  <label className="btn secondary">
                    {t('replace')}
                    <input
                      type="file"
                      accept="image/png,image/jpeg,.jpg,.jpeg,.png,application/pdf"
                      hidden
                      onChange={(event) => {
                        const file = event.target.files?.[0]
                        if (file) void upload(file, image.id)
                        event.target.value = ''
                      }}
                    />
                  </label>
                  <button
                    type="button"
                    className="danger"
                    onClick={() => void api(`/api/menus/${menuId}/images/${image.id}`, { method: 'DELETE' }).then(() => load())}
                  >
                    {t('delete')}
                  </button>
                </div>
                </div>
              </div>
            ))}
          </div>
          {screen && images.length > 0 ? (
            <button
              type="button"
              data-testid="save-placements"
              onClick={() => {
                void api(`/api/menus/${menuId}/placements`, {
                  method: 'PUT',
                  body: JSON.stringify({
                    pages: images.map((image) => ({ imageId: image.id, screenIds: picks[image.id] ?? [] })),
                  }),
                })
                  .then(() => load())
                  .catch((caught: unknown) => setError(explain(t, caught)))
              }}
            >
              {t('saveAssignments')}
            </button>
          ) : null}
        </section>
      {confirmDelete ? (
        <ConfirmDialog
          title={t('deleteMenu')}
          body={t('deleteMenuConfirm')}
          confirmLabel={t('confirm')}
          cancelLabel={t('cancel')}
          danger
          onClose={() => setConfirmDelete(false)}
          onConfirm={() => {
            setConfirmDelete(false)
            void api(`/api/menus/${menuId}`, { method: 'DELETE' })
              .then(() => go(backTo))
              .catch((caught: unknown) => setError(explain(t, caught)))
          }}
        />
      ) : null}
    </main>
  )
}

function screenGroups(screens: AssignScreen[]): Array<{ key: string; name: string; screens: AssignScreen[] }> {
  const groups = new Map<string, { key: string; name: string; screens: AssignScreen[] }>()
  for (const screen of screens) {
    const key = screen.branchId ?? 'none'
    const current = groups.get(key) ?? { key, name: screen.branchName || key, screens: [] }
    current.screens.push(screen)
    groups.set(key, current)
  }
  return [...groups.values()]
}
