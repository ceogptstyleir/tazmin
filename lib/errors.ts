/** خطاهای دامنه با پیام فارسی امن برای نمایش به کاربر */

export class AppError extends Error {
  constructor(
    public readonly code: string,
    message: string,
    public readonly status: number = 400,
  ) {
    super(message)
    this.name = 'AppError'
  }
}

export class UnauthorizedError extends AppError {
  constructor(message = 'ابتدا وارد حساب کاربری خود شوید.') {
    super('UNAUTHORIZED', message, 401)
    this.name = 'UnauthorizedError'
  }
}

export class ForbiddenError extends AppError {
  constructor(message = 'شما به این بخش دسترسی ندارید.') {
    super('FORBIDDEN', message, 403)
    this.name = 'ForbiddenError'
  }
}

export class NotFoundError extends AppError {
  constructor(message = 'مورد درخواستی پیدا نشد.') {
    super('NOT_FOUND', message, 404)
    this.name = 'NotFoundError'
  }
}

export class ValidationError extends AppError {
  constructor(message: string) {
    super('VALIDATION', message, 422)
    this.name = 'ValidationError'
  }
}

export class ConflictError extends AppError {
  constructor(message: string) {
    super('CONFLICT', message, 409)
    this.name = 'ConflictError'
  }
}

/** تبدیل خطای ناشناخته به پیام امن — جزئیات فنی هرگز به کاربر نشان داده نمی‌شود */
export function toUserMessage(error: unknown): string {
  if (error instanceof AppError) return error.message
  if (error instanceof Error && /Duplicate entry/i.test(error.message)) {
    return 'این مورد تکراری است.'
  }
  console.error('[tazmin] unexpected error:', error)
  return 'خطای غیرمنتظره رخ داد. دوباره تلاش کنید.'
}
