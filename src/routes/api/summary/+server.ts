import { json } from '@sveltejs/kit';
import { getPageMeta } from '#lib/siteMeta.ts';
import type { RequestHandler } from './$types';

export const GET: RequestHandler = ({ url }) => {
	const rawPath = url.searchParams.get('path') ?? '/';
	const meta = getPageMeta(rawPath, url.origin);

	return json(
		{
			siteName: meta.siteName,
			type: meta.type,
			title: meta.title,
			description: meta.description,
			url: meta.url,
			locale: meta.locale,
			location: meta.location,
			contact: meta.contact,
			openGraph: {
				'og:type': meta.type,
				'og:site_name': meta.siteName,
				'og:title': meta.title,
				'og:description': meta.description,
				'og:url': meta.url,
				'og:locale': meta.locale
			},
			twitter: {
				'twitter:card': 'summary',
				'twitter:title': meta.title,
				'twitter:description': meta.description
			}
		},
		{
			headers: {
				'cache-control': 'public, max-age=300, s-maxage=3600'
			}
		}
	);
};
