import type {APIRoute} from 'astro';
import {proxyGameRequest} from '../../server/game-proxy';
export const prerender = false;
export const ALL: APIRoute = ({request}) => proxyGameRequest(request);
