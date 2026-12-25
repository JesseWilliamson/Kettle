import { Capacitor } from '@capacitor/core'
import { Filesystem, Directory } from '@capacitor/filesystem'
import { Share } from '@capacitor/share'

export async function exportVault(blob: Blob, name: string) {
  if (Capacitor.getPlatform() !== 'ios') {
    const a = document.createElement('a')
    a.href = URL.createObjectURL(blob)
    a.download = name
    a.click()
    setTimeout(() => URL.revokeObjectURL(a.href), 30000)
    return
  }
  const directory = Directory.Cache
  const folder = 'Fillament-' + crypto.randomUUID()
  const path = folder + '/' + name.replace(/[^\p{L}\p{N} ._()-]/gu, '_').slice(0,55).replace(/\.(zip|json)$/i, '') + (name.endsWith('.json')?'.json':'.zip')
  await Filesystem.mkdir({directory, path:folder})
  try {
    const step = 768 * 1024
    for (let i = 0; i < blob.size; i += step) {
      const data = await new Promise<string>((resolve,reject)=>{
        const reader = new FileReader()
        reader.onerror = () => reject(reader.error)
        reader.onload = () => resolve(String(reader.result).split(',')[1])
        reader.readAsDataURL(blob.slice(i, i+step))
      })
      if (i===0) await Filesystem.writeFile({path,directory,data})
      else await Filesystem.appendFile({path,directory,data})
    }
    const {uri} = await Filesystem.getUri({path,directory})
    await Share.share({title:name,files:[uri]})
  } finally {
    await Filesystem.rmdir({path:folder,directory,recursive:true}).catch(()=>{})
  }
}
