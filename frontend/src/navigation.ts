import type { Page } from './api'

export type Route = { page: Page; asset: string; incident?: string }
export type NavigationOptions = { incidentId?: string | null }
const pages: Page[] = ['overview','equipment','insights','diagnostics','maintenance','impact']

export function parseRoute(hash: string, fallbackAsset = 'PMP-02'): Route {
  const [path, search = ''] = hash.replace(/^#/, '').split('?')
  const [page, asset] = path.split('/')
  return {
    page: pages.includes(page as Page) ? page as Page : 'overview',
    asset: asset || fallbackAsset,
    incident: new URLSearchParams(search).get('incident') || undefined,
  }
}

export function routeHash(route: Route) {
  const query = route.incident ? '?'+new URLSearchParams({incident:route.incident}).toString() : ''
  return '#'+route.page+'/'+route.asset+query
}
