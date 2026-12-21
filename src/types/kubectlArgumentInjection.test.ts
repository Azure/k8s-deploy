import {vi} from 'vitest'
vi.mock('@actions/exec')
vi.mock('fs')
vi.mock('@actions/core', async (importOriginal) => ({
   ...(await importOriginal<typeof import('@actions/core')>()),
   getInput: vi.fn(() => ''),
   debug: vi.fn(),
   info: vi.fn(),
   startGroup: vi.fn(),
   endGroup: vi.fn()
}))

import {execFileSync} from 'node:child_process'
import * as fs from 'fs'
import * as core from '@actions/core'
import * as exec from '@actions/exec'
import {reject} from '../actions/reject.js'
import {DeploymentStrategy} from './deploymentStrategy.js'
import {Kubectl} from './kubectl.js'
import {
   PrivateKubectl,
   containsFilenames,
   extractFileNames,
   replaceFileNamesWithShallowNamesRelativeToTemp
} from './privatekubectl.js'

describe.each([
   {mode: 'local', Client: Kubectl},
   {mode: 'private cluster', Client: PrivateKubectl}
])('$mode argument injection', ({Client}) => {
   let kubectl: Kubectl
   let commands: string[][]

   beforeEach(() => {
      commands = []
      kubectl = new Client('kubectl', 'staging', true, 'rg', 'cluster')
      vi.spyOn(core, 'getInput').mockImplementation((name) => {
         if (name === 'traffic-split-method') return 'pod'
         if (name === 'route-method') return 'service'
         return ''
      })
      vi.mocked(exec.getExecOutput).mockImplementation(async (tool, args) => {
         if (tool === 'az') {
            // Verify the actual argv reconstructed by the in-cluster shell.
            const command = args[args.indexOf('--command') + 1]
            const output = execFileSync(
               'sh',
               ['-c', `kubectl() { printf '%s\\0' "$@"; }; ${command}`],
               {encoding: 'utf8'}
            )
            commands.push(output.split('\0').slice(0, -1))
            return {
               exitCode: 0,
               stdout: JSON.stringify({logs: '', exitCode: 0}),
               stderr: ''
            }
         }
         commands.push(args)
         return {exitCode: 0, stdout: '', stderr: ''}
      })
   })

   afterEach(() => vi.restoreAllMocks())

   it.each([
      [DeploymentStrategy.CANARY, ['-canary', '-baseline']],
      [DeploymentStrategy.BLUE_GREEN, ['-green']]
   ])(
      'keeps selector payloads positional in %s reject',
      async (strategy, suffixes) => {
         vi.spyOn(fs, 'readFileSync').mockReturnValue(`
apiVersion: apps/v1
kind: Deployment
metadata:
  name: "--selector=app!=zzz"
  namespace: production
`)

         await reject(kubectl, ['manifest.yaml'], strategy, '10m')

         expect(commands).toEqual(
            suffixes.map((suffix) => [
               'delete',
               '--timeout=10m',
               '--insecure-skip-tls-verify',
               '--namespace=production',
               '--',
               'Deployment',
               `--selector=app!=zzz${suffix}`
            ])
         )
      }
   )

   it.each([
      '--all',
      '-A',
      '--filename=/tmp/untrusted.yaml',
      '--server=https://untrusted.invalid'
   ])('keeps delete payload %s after the option terminator', async (name) => {
      await kubectl.delete(['Deployment', name], undefined, '5m')
      expect(commands).toEqual([
         [
            'delete',
            '--timeout=5m',
            '--insecure-skip-tls-verify',
            '--namespace=staging',
            '--',
            'Deployment',
            name
         ]
      ])
   })

   it('preserves targeted deletion and the default namespace', async () => {
      await kubectl.delete(['Deployment', 'web-canary'])
      expect(commands).toEqual([
         [
            'delete',
            '--insecure-skip-tls-verify',
            '--namespace=staging',
            '--',
            'Deployment',
            'web-canary'
         ]
      ])
   })

   it.each([
      '--',
      '--filename=/tmp/untrusted.yaml',
      '--server=https://untrusted.invalid'
   ])('binds namespace payload %s to its option', async (namespace) => {
      await kubectl.delete(['Deployment', 'web-canary'], namespace)
      expect(commands).toEqual([
         [
            'delete',
            '--insecure-skip-tls-verify',
            `--namespace=${namespace}`,
            '--',
            'Deployment',
            'web-canary'
         ]
      ])
   })

   it('protects namespace annotation and describe positional names', async () => {
      const name = '--server=https://untrusted.invalid'
      await kubectl.annotate('namespace', name, 'key=value')
      await kubectl.describe('Deployment', name)
      for (const command of commands) {
         expect(command.indexOf(name)).toBeGreaterThan(command.indexOf('--'))
         expect(command.indexOf('--')).toBeGreaterThan(0)
      }
   })

   it('protects resource kinds, annotation values and labels', async () => {
      const payload = '--server=https://untrusted.invalid'
      await kubectl.getResource(payload, 'web')
      await kubectl.checkRolloutStatus(payload, 'web', undefined, '5m')
      await kubectl.annotate(payload, 'web', payload)
      vi.spyOn(fs, 'readFileSync').mockReturnValue('')
      vi.spyOn(fs, 'writeFileSync').mockImplementation(() => {})
      vi.spyOn(fs, 'existsSync').mockReturnValue(true)
      await kubectl.annotateFiles('/tmp/manifest.yaml', payload)
      await kubectl.labelFiles('/tmp/manifest.yaml', [payload])
      expect(commands).toHaveLength(5)
      for (const command of commands) {
         const separator = command.indexOf('--')
         expect(separator).toBeGreaterThan(0)
         expect(
            command.slice(0, separator).some((arg) => arg.startsWith(payload))
         ).toBe(false)
         expect(
            command.slice(separator + 1).some((arg) => arg.startsWith(payload))
         ).toBe(true)
      }
   })
})

it('does not interpret positional names as private-cluster filename options', () => {
   const args = [
      'kubectl',
      'delete',
      '--',
      'Deployment',
      '--filename=/tmp/untrusted.yaml',
      '-f',
      '/tmp/other.yaml'
   ]
   expect(containsFilenames(args)).toBe(false)
   expect(extractFileNames(args)).toEqual([])
   expect(replaceFileNamesWithShallowNamesRelativeToTemp(args)).toEqual(args)
})

it('only processes genuine filename options before the separator', () => {
   const args = [
      'kubectl',
      'annotate',
      '-f',
      '/tmp/manifest.yaml',
      '--',
      '--filename=/tmp/untrusted.yaml'
   ]
   vi.spyOn(fs, 'readFileSync').mockReturnValue('manifest contents')
   vi.spyOn(fs, 'writeFileSync').mockImplementation(() => {})
   vi.spyOn(fs, 'existsSync').mockReturnValue(true)
   try {
      expect(containsFilenames(args)).toBe(true)
      expect(extractFileNames(args)).toEqual(['/tmp/manifest.yaml'])
      const rewritten = replaceFileNamesWithShallowNamesRelativeToTemp(args)
      expect(rewritten.slice(4)).toEqual(args.slice(4))
      expect(fs.readFileSync).toHaveBeenCalledWith('/tmp/manifest.yaml')
      expect(fs.readFileSync).not.toHaveBeenCalledWith('/tmp/untrusted.yaml')
      expect(fs.writeFileSync).toHaveBeenCalledTimes(1)
   } finally {
      vi.restoreAllMocks()
   }
})
