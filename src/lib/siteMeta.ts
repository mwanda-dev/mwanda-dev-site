export const SITE_NAME = 'Mwanda.dev';
export const SITE_LOCALE = 'en_ZM';
export const SITE_LOCATION = 'Lusaka, Zambia';
export const SITE_IMAGE_PATH = '/og.png';
export const SITE_IMAGE_WIDTH = 1200;
export const SITE_IMAGE_HEIGHT = 630;
export const SITE_IMAGE_ALT = 'Mwanda.dev — Websites that match your level.';
export const SITE_CONTACT = {
	email: 'hello@mwanda.dev',
	whatsapp: 'https://wa.me/260771327426'
} as const;

export interface PageMeta {
	path: string;
	title: string;
	description: string;
}

export const DEFAULT_PAGE_META: PageMeta = {
	path: '/',
	title: 'Mwanda.dev — Websites that match your level.',
	description:
		'Custom websites and behind-the-scenes systems for creators with an audience and businesses with real customers. Based in Lusaka, Zambia.'
};

const PAGE_META = new Map<string, PageMeta>([
	['/', DEFAULT_PAGE_META],
	[
		'/contact',
		{
			path: '/contact',
			title: 'Contact — Mwanda.dev',
			description:
				'Work directly with Mwanda from first message to launch. Websites, booking flows, and automated follow-ups for creators and local service businesses.'
		}
	]
]);

export function getPageMeta(pathname: string, origin: string) {
	const normalizedPath = pathname === '/' ? '/' : pathname.replace(/\/+$/, '');
	const page = PAGE_META.get(normalizedPath) ?? DEFAULT_PAGE_META;
	const url = new URL(page.path, origin).toString();
	const image = new URL(SITE_IMAGE_PATH, origin).toString();

	return {
		...page,
		url,
		image,
		imageWidth: SITE_IMAGE_WIDTH,
		imageHeight: SITE_IMAGE_HEIGHT,
		imageAlt: SITE_IMAGE_ALT,
		siteName: SITE_NAME,
		type: 'website' as const,
		locale: SITE_LOCALE,
		location: SITE_LOCATION,
		contact: SITE_CONTACT
	};
}
