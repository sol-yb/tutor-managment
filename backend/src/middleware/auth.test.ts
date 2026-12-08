import type { NextFunction, Response } from 'express';
import { describe, expect, it, vi } from 'vitest';
import { requireRole, requireTutorApplicationAccess, type AuthRequest } from './auth.js';

function createRequest(role: string, applicationOnly: boolean): AuthRequest {
  return { auth: { userId: 'user-id', role, applicationOnly } } as AuthRequest;
}

function createResponse() {
  return {
    status: vi.fn().mockReturnThis(),
    json: vi.fn().mockReturnThis(),
  } as unknown as Response;
}

describe('authorization for tutor application sessions', () => {
  it('does not allow application-only tokens to use normal role routes', () => {
    const request = createRequest('TUTOR', true);
    const response = createResponse();
    const next = vi.fn() as NextFunction;

    requireRole('TUTOR')(request, response, next);

    expect(response.status).toHaveBeenCalledWith(403);
    expect(next).not.toHaveBeenCalled();
  });

  it('allows tutor application access for application-only tutor tokens', () => {
    const request = createRequest('TUTOR', true);
    const response = createResponse();
    const next = vi.fn() as NextFunction;

    requireTutorApplicationAccess('TUTOR')(request, response, next);

    expect(next).toHaveBeenCalledOnce();
    expect(response.status).not.toHaveBeenCalled();
  });

  it('does not allow application-only tutor tokens to impersonate admins', () => {
    const request = createRequest('TUTOR', true);
    const response = createResponse();
    const next = vi.fn() as NextFunction;

    requireTutorApplicationAccess('SYSTEM_ADMIN')(request, response, next);

    expect(response.status).toHaveBeenCalledWith(403);
    expect(next).not.toHaveBeenCalled();
  });
});
