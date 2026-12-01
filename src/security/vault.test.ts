import 'fake-indexeddb/auto'
import { describe, expect, it } from 'vitest'
import { LockedOutError, Vault, WrongPassphraseError } from './vault'

describe('vault', () => {
  it('encrypts records and photos; nothing readable while locked or with the wrong passphrase', async () => {
    const v = new Vault('t1')
    await v.create('correct horse battery')
    await v.put('items', 'a', { name: 'Linen shirt' })
    await v.putBlob('img', new Uint8Array([1, 2, 3]))
    expect(await v.getAll('items')).toEqual([{ name: 'Linen shirt' }])

    // Raw storage holds only ciphertext.
    const raw = await new Promise<{ ct: ArrayBuffer }>((res) => {
      const r = indexedDB.open('t1'); r.onsuccess = () => { const g = r.result.transaction('items').objectStore('items').get('a'); g.onsuccess = () => res(g.result) }
    })
    expect(new TextDecoder().decode(raw.ct)).not.toContain('Linen')

    v.lock()
    await expect(v.getAll('items')).rejects.toThrow('locked')
    await expect(v.unlock('wrong passphrase!!')).rejects.toBeInstanceOf(WrongPassphraseError)
    await v.unlock('correct horse battery')
    expect(Array.from((await v.getBlob('img'))!)).toEqual([1, 2, 3])
  })

  it('binds ciphertext to its slot: a copied row does not decrypt elsewhere', async () => {
    const v = new Vault('t2')
    await v.create('another long passphrase')
    await v.put('items', 'a', { secret: 1 })
    const row = await new Promise<{ iv: string; ct: ArrayBuffer }>((res) => {
      const r = indexedDB.open('t2'); r.onsuccess = () => { const g = r.result.transaction('items').objectStore('items').get('a'); g.onsuccess = () => res(g.result) }
    })
    await new Promise<void>((res) => {
      const r = indexedDB.open('t2'); r.onsuccess = () => { const tx = r.result.transaction('outfits', 'readwrite'); tx.objectStore('outfits').put({ id: 'a', iv: row.iv, ct: row.ct }); tx.oncomplete = () => res() }
    })
    expect(await v.getAll('outfits')).toEqual([])
  })

  it('backs off after repeated wrong attempts and supports passphrase change', async () => {
    const v = new Vault('t3')
    await v.create('first passphrase here')
    v.lock()
    for (let i = 0; i < 5; i++) await expect(v.unlock('nope nope nope', 1000)).rejects.toBeInstanceOf(WrongPassphraseError)
    await expect(v.unlock('first passphrase here', 2000)).rejects.toBeInstanceOf(LockedOutError)
    await v.unlock('first passphrase here', 1000 + 31_000)
    await v.changePassphrase('first passphrase here', 'second passphrase here')
    v.lock()
    await expect(v.unlock('first passphrase here')).rejects.toBeInstanceOf(WrongPassphraseError)
    await v.unlock('second passphrase here')
    expect(v.unlocked).toBe(true)
  }, 60_000)
})
