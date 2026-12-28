import type { Session } from '../contracts/people.js';

export interface LoginRoute {
  Reply: {
    200: Session;
    400: { error: string };
    401: { error: string };
    403: { error: string };
    500: { error: string };
  };
}

export interface RegisterRoute {
  Reply: { 201: Session; 400: { error: string }; 409: { error: string }; 500: { error: string } };
}
