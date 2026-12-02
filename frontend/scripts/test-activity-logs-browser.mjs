import assert from 'node:assert/strict'
import { fileURLToPath } from 'node:url'
import { createServer } from 'vite'
import { withChrome } from './browserHarness.mjs'

const setup = () => {
  if (location.protocol !== 'http:') return
  const role = new URLSearchParams(location.search).get('role')
  const user = { userId: 'fixture-admin', fullName: 'Test Administrator', role }
  if (role) {
    const payload = btoa(JSON.stringify({ exp: Math.floor(Date.now() / 1000) + 3600 }))
    localStorage.setItem('politikapp_auth', JSON.stringify({
      token: `fixture.${payload}.fixture`,
      user,
    }))
  } else {
    localStorage.removeItem('politikapp_auth')
  }

  const actions = ['PUBLISH', 'APPROVE', 'UPDATE']
  const labels = ['Published article', 'Approved article', 'Edited article']
  const rows = Array.from({ length: 21 }, (_, index) => ({
    id: `activity-${index}`,
    actorName: 'Test Administrator',
    actorId: 'fixture-admin',
    action: actions[index % actions.length],
    actionLabel: labels[index % actions.length],
    category: 'NEWS',
    recordTitle: `TC-306 Article ${index}`,
    recordType: 'NEWS_ARTICLE',
    recordTypeLabel: 'News article',
    recordId: `fixture-article-${index}`,
    timestamp: new Date(Date.UTC(2026, 11, 2, 4, 0, 21 - index)).toISOString(),
  }))
  rows.push({ ...rows[20], id: 'profile-activity', category: 'POLITICIAN_PROFILE', action: 'UPDATE_PROFILE',
    actionLabel: 'Edited politician profile', recordTitle: 'TC-306 Profile', recordTypeLabel: 'Politician profile' })
  rows.push({ ...rows[20], id: 'source-activity', category: 'OTHER', action: 'UPDATE_SOURCE',
    actionLabel: 'Saved news source', recordTitle: 'TC-306 Source', recordTypeLabel: 'News source' })
  const actionOptions = actions.map((value, index) => ({ value, label: labels[index] }))
  const originalFetch = window.fetch
  window.activityRequests = []
  window.failNextActivityRequest = false
  window.fetch = async (input, options) => {
    const { pathname, searchParams } = new URL(input, location.href)
    if (pathname.startsWith('/api/admin/activity-logs')) {
      window.activityRequests.push({ path: pathname, params: Object.fromEntries(searchParams) })
      if (!options?.headers?.Authorization || role !== 'ADMIN') {
        return Response.json({ message: 'Forbidden' }, { status: 403 })
      }
      await new Promise(resolve => setTimeout(resolve, 350))
      if (window.failNextActivityRequest) {
        window.failNextActivityRequest = false
        return Response.json({ message: 'Fixture request failed' }, { status: 503 })
      }
      if (pathname.endsWith('/activity-logs')) {
        const page = Number(searchParams.get('page') || 0)
        const search = searchParams.get('search')?.toLowerCase()
        const action = searchParams.get('action')
        const category = searchParams.get('category')
        const filtered = rows.filter(row => (!search || `${row.actionLabel} ${row.recordTitle}`.toLowerCase().includes(search))
          && (!action || row.action === action) && (!category || row.category === category))
        return Response.json({ content: filtered.slice(page * 20, (page + 1) * 20),
          totalPages: Math.ceil(filtered.length / 20), totalElements: filtered.length,
          totals: { all: 23, news: 21, politicianProfile: 1 }, actions: actionOptions })
      }
      const row = rows.find(entry => pathname.endsWith('/' + entry.id))
      return Response.json({ activity: row, previousValues: { Headline: 'Before the edit' },
        updatedValues: { Headline: 'After the edit' } })
    }
    if (pathname === '/api/admin/news') return Response.json({ content: [], totalPages: 0 })
    if (pathname === '/api/admin/news/summary') return Response.json({})
    if (pathname === '/users/me') return Response.json(user)
    if (pathname.startsWith('/api/')) return Response.json([])
    return originalFetch(input, options)
  }
}

const server = await createServer({
  root: fileURLToPath(new URL('../', import.meta.url)),
  server: { host: '127.0.0.1', port: 0, hmr: false },
})

try {
  await server.listen()
  const dashboard = `http://127.0.0.1:${server.httpServer.address().port}/admin/dashboard`
  const path = '/admin/dashboard/activity-logs'
  await withChrome(async ({ call, sessionId, evaluate, until, click, input, navigate }) => {
    await call('Page.addScriptToEvaluateOnNewDocument', { source: `(${setup})();` }, sessionId)
    await call('Emulation.setTimezoneOverride', { timezoneId: 'Asia/Singapore' }, sessionId)
    await call('Emulation.setDeviceMetricsOverride', {
      width: 1440, height: 900, deviceScaleFactor: 1, mobile: false,
    }, sessionId)
    await navigate(dashboard + '?role=ADMIN')
    const nav = 'document.querySelector(".topNavHorizontalNav")'
    await until(`${nav}?.querySelector('[aria-label="Activity Logs"]')`)
    assert.deepEqual(await evaluate(`Array.from(${nav}.querySelectorAll('button'), button => button.getAttribute('aria-label'))`),
      ['News', 'Politicians', 'Compare', 'News Admin', 'Activity Logs'])
    assert.equal(await evaluate('document.querySelector(".adminDashboardNav, #activityLogsTitle")'), null)
    await evaluate(`${nav}.querySelector('[aria-label="Activity Logs"]').click()`)
    await until('document.body.innerText.includes("Loading activity logs")')
    await until('document.querySelectorAll(".activityLogTable tbody tr").length === 20')
    assert.equal(await evaluate('location.pathname'), path)
    assert.deepEqual(await evaluate('Array.from(document.querySelectorAll(".activityLogSummary strong"), element => element.textContent)'),
      ['23', '21', '1'])
    assert.match(await evaluate('document.querySelector(".activityLogTable tbody tr").innerText'), /Article 0\b/)
    await evaluate(`document.querySelector('[aria-label="Next page"]').click()`)
    await until('document.querySelector(".activityLogTable tbody tr")?.innerText.includes("Article 20")')
    assert.match(await evaluate('document.querySelector(".activityLogTable tbody").innerText'), /Saved news source/)
    await click('Politician Profile Activity Logs')
    await until('document.querySelector(".activityLogTable tbody tr")?.innerText.includes("Edited politician profile")')
    assert.equal(await evaluate('window.activityRequests.at(-1).params.category'), 'POLITICIAN_PROFILE')
    await click('News Activity Logs')
    await until('document.querySelectorAll(".activityLogTable tbody tr").length === 20')
    await input('Search', 'Edited article TC-306 Article 2')
    await input('Action', 'UPDATE')
    await input('From date', '2026-12-02')
    await input('To date', '2026-12-02')
    await click('Apply filters')
    await until('document.querySelectorAll(".activityLogTable tbody tr").length === 2')
    assert.deepEqual(await evaluate('window.activityRequests.at(-1).params'), {
      search: 'Edited article TC-306 Article 2', action: 'UPDATE', category: 'NEWS', page: '0',
      from: '2026-12-01T16:00:00.000Z', to: '2026-12-02T16:00:00.000Z',
    })
    await evaluate('const button = document.querySelector(".activityLogTable button"); button.focus(); button.click()')
    await until('document.querySelector("[role=dialog]")?.innerText.includes("After the edit")')
    assert.match(await evaluate('document.querySelector("[role=dialog]").innerText'), /Before the edit/)
    await click('Close')
    await until('document.activeElement?.innerText === "View Details"')
    await input('Search', 'nothing matches')
    await click('Apply filters')
    await until('document.body.innerText.includes("No activity logs match")')
    await evaluate('window.failNextActivityRequest = true')
    await click('Clear filters')
    await until('document.body.innerText.includes("Fixture request failed")')
    await click('Retry')
    await until('document.querySelectorAll(".activityLogTable tbody tr").length === 20')

    await call('Emulation.setDeviceMetricsOverride', {
      width: 390, height: 844, deviceScaleFactor: 1, mobile: true,
    }, sessionId)
    await until('document.querySelector(".mobileAppShell .activityLogTable tbody tr")')
    assert.ok(await evaluate('document.documentElement.scrollWidth <= innerWidth + 1'))
    await evaluate(`document.querySelector('[aria-label="Open navigation menu"]').click()`)
    assert.match(await evaluate('document.querySelector("#mobile-nav-dropdown").innerText'), /Activity Logs/)
    assert.doesNotMatch(await evaluate('document.querySelector("#mobile-nav-dropdown").innerText'), /Moderation|Congress Data/)
    await evaluate(`document.querySelector('[aria-label="Close navigation menu"]').click()`)
    await click('View Details')
    await until('document.querySelector("[role=dialog]")?.innerText.includes("After the edit")')
    assert.ok(await evaluate('document.querySelector("[role=dialog]").getBoundingClientRect().right <= innerWidth + 1'))

    for (const role of ['', '?role=CONTRIBUTOR']) {
      await navigate(`http://127.0.0.1:${server.httpServer.address().port}${path}${role}`)
      await until(`location.pathname !== ${JSON.stringify(path)} && window.activityRequests`)
      assert.equal(await evaluate('window.activityRequests.length'), 0)
      assert.equal(await evaluate('document.querySelector("#activityLogsTitle") === null'), true)
    }
  })
  console.log('TC-306 browser checks passed for desktop, mobile, filtering, pagination, details, retry and route access.')
} finally {
  await server.close()
}
