import request from './request'

export const fetchBootstrap = () => request.get('/bootstrap', { timeout: 30000 })
export const fetchItems = () => request.get('/items')
export const saveItem = (id, body) => request.put('/items/' + id, body)
export const fetchTasks = () => request.get('/tasks')
export const createTask = (body) => request.post('/tasks', body)
