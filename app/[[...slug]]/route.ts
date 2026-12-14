import { env } from 'cloudflare:workers';
import { serve } from '@/lib/handler';

export const dynamic = 'force-dynamic';

const handle = (request: Request) => serve(request, env);
export { handle as GET, handle as HEAD, handle as POST, handle as PUT, handle as PATCH, handle as DELETE };
