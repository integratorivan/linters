import type {
  FastifyInstance,
  FastifyReply,
  FastifyRequest,
  RouteGenericInterface,
  RouteShorthandOptions,
} from 'fastify';

export type HttpMethod = 'DELETE' | 'GET' | 'PATCH' | 'POST' | 'PUT';

export type ReplyContract = Record<number, unknown>;

export interface TypedRouteContract extends RouteGenericInterface {
  Reply: ReplyContract;
}

export type TypedResponse<R extends ReplyContract> = {
  readonly [S in keyof R & number]: { readonly body: R[S]; readonly status: S };
}[keyof R & number];

export type ResponseHeaders = Pick<
  FastifyReply,
  'clearCookie' | 'header' | 'headers' | 'setCookie'
>;

export type TypedRouteHandler<T extends TypedRouteContract> = (
  request: FastifyRequest<T>,
  reply: ResponseHeaders,
) => Promise<TypedResponse<T['Reply']>>;

/** Registers a route whose handler must pair every HTTP status with its declared body type. */
export function registerTypedRoute<T extends TypedRouteContract>(
  app: FastifyInstance,
  method: HttpMethod,
  url: string,
  handler: TypedRouteHandler<T>,
  options?: RouteShorthandOptions,
) {
  app.route({
    ...options,
    method,
    url,
    handler: async (request, reply) => {
      const response = await handler(request as FastifyRequest<T>, reply);
      const status: number = response.status;
      return reply.code(status).send(response.body);
    },
  });
}
