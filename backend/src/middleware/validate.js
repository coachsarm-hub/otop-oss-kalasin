function formatZodIssues(issues) {
  return issues.map((issue) => ({
    path: issue.path.join('.'),
    message: issue.message,
  }));
}

function validateBody(schema) {
  return (req, res, next) => {
    const result = schema.safeParse(req.body ?? {});
    if (!result.success) {
      return res.status(422).json({
        error: {
          code: 'VALIDATION_ERROR',
          message: 'ข้อมูลที่ส่งไม่ถูกต้อง',
          details: formatZodIssues(result.error.issues),
        },
      });
    }
    req.validatedBody = result.data;
    return next();
  };
}

function validateQuery(schema) {
  return (req, res, next) => {
    const result = schema.safeParse(req.query ?? {});
    if (!result.success) {
      return res.status(422).json({
        error: {
          code: 'VALIDATION_ERROR',
          message: 'พารามิเตอร์ค้นหาไม่ถูกต้อง',
          details: formatZodIssues(result.error.issues),
        },
      });
    }
    req.validatedQuery = result.data;
    return next();
  };
}

module.exports = { validateBody, validateQuery };
