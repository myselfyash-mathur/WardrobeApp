import 'fake-indexeddb/auto'
import { describe, expect, it } from 'vitest'
import { item } from '../core/fixtures.test-helpers'
import { exportBackup, importBackup } from './backup'
import { sniffImageType } from './ingest'
import { Vault } from './vault'

const JPEG = new Uint8Array([0xff, 0xd8, 0xff, 0xe0, 0, 16, 74, 70, 73, 70, 0, 1, 1, 0, 0, 1, 0, 1, 0, 0, 0xff, 0xd9])

describe('backup and intake checks', () => {
  it('round-trips through an encrypted file and rejects tampering and junk', async () => {
    const a = new Vault('b1')
    await a.create('source passphrase 1')
    const it1 = { ...item('i1', 'TOP'), imageId: 'img1', thumbId: 'th1', name: 'Linen shirt' }
    await a.put('items', it1.id, it1)
    await a.putBlob('img1', JPEG); await a.putBlob('th1', JPEG)
    // A hostile record and a non-image blob sneaking in.
    await a.put('items', 'evil', { ...it1, id: 'evil', category: '<script>', imageId: 'x', thumbId: 'y' })
    await a.putBlob('x', new TextEncoder().encode('<svg onload=alert(1)>'))

    const file = await exportBackup(a, 'backup passphrase 1')
    expect(await file.text()).not.toContain('Linen')

    const b = new Vault('b2')
    await b.create('target passphrase 1')
    await expect(importBackup(b, file, 'wrong backup pass')).rejects.toThrow('Wrong backup passphrase')
    const summary = await importBackup(b, file, 'backup passphrase 1')
    expect(summary.items).toBe(1)
    expect(summary.skipped).toBeGreaterThanOrEqual(2)
    expect((await b.getAll<{ name: string }>('items')).map((x) => x.name)).toEqual(['Linen shirt'])
    expect(await b.getBlob('x')).toBeUndefined()

    const tampered = JSON.parse(await file.text())
    tampered.data = tampered.data.slice(0, -8) + 'AAAAAAAA'
    await expect(importBackup(b, new Blob([JSON.stringify(tampered)]), 'backup passphrase 1')).rejects.toThrow()
    await expect(importBackup(b, new Blob(['<html><script>alert(1)</script>']), 'x')).rejects.toThrow('not a Wardrobe backup')
  }, 60_000)

  it('sniffs only real image formats', () => {
    expect(sniffImageType(JPEG)).toBe('jpeg')
    expect(sniffImageType(new Uint8Array([0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a]))).toBe('png')
    expect(sniffImageType(new TextEncoder().encode('<svg xmlns="http://www.w3.org/2000/svg">'))).toBeUndefined()
    expect(sniffImageType(new TextEncoder().encode('<!DOCTYPE html><script>'))).toBeUndefined()
    expect(sniffImageType(new TextEncoder().encode('GIF89a......'))).toBeUndefined()
  })
})
