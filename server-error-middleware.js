export function notFound(req, res) {
  res.status(404).json({ error: `Rota não encontrada: ${req.method} ${req.path}` });
}

export function errorHandler(error, req, res, _next) {
  if (error?.code === 'LIMIT_FILE_SIZE') return res.status(413).json({ error: 'Arquivo excede o limite configurado.' });
  if (error?.name === 'MulterError') return res.status(400).json({ error: 'Falha no upload do arquivo.' });
  if (error?.message === 'Formato de arquivo não permitido.') return res.status(415).json({ error: error.message });
  if (error?.statusCode === 0) return res.status(400).json({ error: error.message });
  if (error?.name === 'ZodError') {
    return res.status(400).json({ error: 'Dados inválidos.', details: error.issues.map((issue) => ({ path: issue.path.join('.'), message: issue.message })) });
  }
  if (error?.code === '23505') return res.status(409).json({ error: 'Este registro já existe.' });
  if (error?.code === '23503') return res.status(400).json({ error: 'Referência inválida.' });
  if (error?.code === '23514') return res.status(400).json({ error: 'Dados incompatíveis com as regras do sistema.' });
  const status = Number(error?.statusCode || 500);
  if (status >= 500) console.error('[api] Erro não tratado:', error);
  res.status(status).json({ error: status >= 500 ? 'Erro interno do servidor.' : error.message });
}

export function httpError(statusCode, message) {
  const error = new Error(message);
  error.statusCode = statusCode;
  return error;
}
