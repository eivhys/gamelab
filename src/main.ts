import { preview } from './preview'

const canvas = document.createElement('canvas')
canvas.style.cssText = 'position:fixed;inset:0;width:100%;height:100%;display:block'
document.body.append(canvas)
const which = new URLSearchParams(location.search).get('preview')
if (which !== null) preview(canvas, which || 'fight')
