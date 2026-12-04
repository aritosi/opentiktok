import { mkdtempSync, rmSync, writeFileSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { afterAll, describe, expect, it } from 'vitest'

import { inspectZip } from '../../src/main/media/zip'

const root = mkdtempSync(join(tmpdir(), 'wb-zip-'))

afterAll(() => {
  rmSync(root, { recursive: true, force: true })
})

const CRC_TABLE = (() => {
  const table = new Int32Array(256)
  for (let n = 0; n < 256; n += 1) {
    let c = n
    for (let k = 0; k < 8; k += 1) c = c & 1 ? 0xedb88320 ^ (c >>> 1) : c >>> 1
    table[n] = c
  }
  return table
})()

function crc32(buffer: Buffer): number {
  let crc = -1
  for (const byte of buffer) crc = CRC_TABLE[(crc ^ byte) & 0xff]! ^ (crc >>> 8)
  return (crc ^ -1) >>> 0
}

function buildZip(entries: { name: string; data: Buffer }[]): Buffer {
  const locals: Buffer[] = []
  const centrals: Buffer[] = []
  let offset = 0
  for (const entry of entries) {
    const name = Buffer.from(entry.name, 'utf8')
    const crc = crc32(entry.data)
    const local = Buffer.alloc(30 + name.length)
    local.writeUInt32LE(0x04034b50, 0)
    local.writeUInt16LE(20, 4)
    local.writeUInt16LE(0, 6)
    local.writeUInt16LE(0, 8)
    local.writeUInt32LE(crc, 14)
    local.writeUInt32LE(entry.data.length, 18)
    local.writeUInt32LE(entry.data.length, 22)
    local.writeUInt16LE(name.length, 26)
    name.copy(local, 30)
    const central = Buffer.alloc(46 + name.length)
    central.writeUInt32LE(0x02014b50, 0)
    central.writeUInt16LE(20, 4)
    central.writeUInt16LE(20, 6)
    central.writeUInt16LE(0, 8)
    central.writeUInt16LE(0, 10)
    central.writeUInt32LE(crc, 16)
    central.writeUInt32LE(entry.data.length, 20)
    central.writeUInt32LE(entry.data.length, 24)
    central.writeUInt16LE(name.length, 28)
    central.writeUInt32LE(offset, 42)
    name.copy(central, 46)
    locals.push(local, entry.data)
    centrals.push(central)
    offset += local.length + entry.data.length
  }
  const centralDir = Buffer.concat(centrals)
  const eocd = Buffer.alloc(22)
  eocd.writeUInt32LE(0x06054b50, 0)
  eocd.writeUInt16LE(entries.length, 8)
  eocd.writeUInt16LE(entries.length, 10)
  eocd.writeUInt32LE(centralDir.length, 12)
  eocd.writeUInt32LE(offset, 16)
  return Buffer.concat([...locals, centralDir, eocd])
}

function write(name: string, buffer: Buffer): string {
  const path = join(root, name)
  writeFileSync(path, buffer)
  return path
}

describe('ZIP 校验', () => {
  it('接受位于根目录的普通代码包', () => {
    const path = write('ok.zip', buildZip([
      { name: 'main.js', data: Buffer.from('console.log(1)') },
      { name: 'README.md', data: Buffer.from('# readme') }
    ]))
    const result = inspectZip(path)
    expect(result.ok).toBe(true)
    expect(result.problems).toEqual([])
    expect(result.entries.map((entry) => entry.name)).toEqual(['main.js', 'README.md'])
  })

  it('拒绝路径穿越条目', () => {
    const path = write('traversal.zip', buildZip([{ name: '../evil.txt', data: Buffer.from('x') }]))
    const result = inspectZip(path)
    expect(result.ok).toBe(false)
    expect(result.problems.join()).toContain('路径穿越')
  })

  it('拒绝 node_modules 与 .env', () => {
    const path = write('deps.zip', buildZip([
      { name: 'node_modules/pkg/index.js', data: Buffer.from('x') },
      { name: '.env', data: Buffer.from('TOKEN=x') }
    ]))
    const result = inspectZip(path)
    expect(result.ok).toBe(false)
    expect(result.problems.join()).toContain('node_modules')
    expect(result.warnings.join()).toContain('敏感文件')
  })

  it('空 ZIP 无法解析', () => {
    const path = write('empty.zip', buildZip([]))
    expect(() => inspectZip(path)).toThrowError(/没有文件/)
  })

  it('超过 20 MiB 直接拒绝', () => {
    const path = write('big.zip', Buffer.alloc(21 * 1024 * 1024))
    expect(() => inspectZip(path)).toThrowError(/20 MiB/)
  })
})
