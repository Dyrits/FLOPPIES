declare module 'cloudflare:node' {
  export function handleAsNodeRequest(port: number, request: import('@cloudflare/workers-types').Request): Promise<Response>;
}
