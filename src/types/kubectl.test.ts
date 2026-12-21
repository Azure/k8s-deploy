import {vi} from 'vitest'
vi.mock('@actions/exec')
vi.mock('@actions/io')
vi.mock('@actions/core')
vi.mock('@actions/tool-cache')

import {getKubectlPath, Kubectl} from './kubectl.js'
import * as exec from '@actions/exec'
import * as io from '@actions/io'
import * as core from '@actions/core'
import * as toolCache from '@actions/tool-cache'

describe('Kubectl path', () => {
   const version = '1.1'
   const path = 'path'

   it('gets the kubectl path', async () => {
      vi.spyOn(core, 'getInput').mockImplementationOnce(() => '')
      vi.spyOn(io, 'which').mockImplementationOnce(async () => path)

      expect(await getKubectlPath()).toBe(path)
   })

   it('gets the kubectl path with version', async () => {
      vi.spyOn(core, 'getInput').mockImplementationOnce(() => version)
      vi.spyOn(toolCache, 'find').mockImplementationOnce(() => path)

      expect(await getKubectlPath()).toBe(path)
   })

   it('throws if kubectl not found', async () => {
      // without version
      vi.spyOn(io, 'which').mockImplementationOnce(async () => '')
      await expect(() => getKubectlPath()).rejects.toThrow()

      // with verision
      vi.spyOn(core, 'getInput').mockImplementationOnce(() => '')
      vi.spyOn(io, 'which').mockImplementationOnce(async () => '')
      await expect(() => getKubectlPath()).rejects.toThrow()
   })
})

const kubectlPath = 'kubectlPath'
const testNamespace = 'testNamespace'
const defaultNamespace = 'default'
const otherNamespace = 'otherns'
const TEST_TIMEOUT = '120s'

describe('Kubectl class', () => {
   describe('with a success exec return in testNamespace', () => {
      const kubectl = new Kubectl(kubectlPath, testNamespace)
      const mockExecReturn = {exitCode: 0, stdout: 'Output', stderr: ''}

      beforeEach(() => {
         vi.spyOn(exec, 'getExecOutput').mockImplementation(async () => {
            return mockExecReturn
         })
      })

      it('applies a configuration with a single config path', async () => {
         const configPaths = 'configPaths'
         const result = await kubectl.apply(configPaths)
         expect(result).toBe(mockExecReturn)
         expect(exec.getExecOutput).toHaveBeenCalledWith(
            kubectlPath,
            ['apply', '-f', configPaths, `--namespace=${testNamespace}`],
            {silent: false}
         )
      })

      it('applies a configuration with multiple config paths', async () => {
         const configPaths = ['configPath1', 'configPath2', 'configPath3']
         const result = await kubectl.apply(configPaths)
         expect(result).toBe(mockExecReturn)
         expect(exec.getExecOutput).toHaveBeenCalledWith(
            kubectlPath,
            [
               'apply',
               '-f',
               configPaths[0] + ',' + configPaths[1] + ',' + configPaths[2],
               `--namespace=${testNamespace}`
            ],
            {silent: false}
         )
      })

      it('applies a configuration with force when specified', async () => {
         const configPaths = ['configPath1', 'configPath2', 'configPath3']
         const result = await kubectl.apply(configPaths, true)
         expect(result).toBe(mockExecReturn)
         expect(exec.getExecOutput).toHaveBeenCalledWith(
            kubectlPath,
            [
               'apply',
               '-f',
               configPaths[0] + ',' + configPaths[1] + ',' + configPaths[2],
               '--force',
               `--namespace=${testNamespace}`
            ],
            {silent: false}
         )
      })

      it('applies a configuration with server-side when specified', async () => {
         const configPaths = ['configPath1', 'configPath2', 'configPath3']
         const result = await kubectl.apply(configPaths, false, true)
         expect(result).toBe(mockExecReturn)
         expect(exec.getExecOutput).toHaveBeenCalledWith(
            kubectlPath,
            [
               'apply',
               '-f',
               configPaths[0] + ',' + configPaths[1] + ',' + configPaths[2],
               '--server-side',
               `--namespace=${testNamespace}`
            ],
            {silent: false}
         )
      })

      it('applies a configuration with both force and server-side when specified', async () => {
         const configPaths = ['configPath1', 'configPath2', 'configPath3']
         const result = await kubectl.apply(configPaths, true, true)
         expect(result).toBe(mockExecReturn)
         expect(exec.getExecOutput).toHaveBeenCalledWith(
            kubectlPath,
            [
               'apply',
               '-f',
               configPaths[0] + ',' + configPaths[1] + ',' + configPaths[2],
               '--force',
               '--server-side',
               `--namespace=${testNamespace}`
            ],
            {silent: false}
         )
      })

      it('applies a configuration with timeout when specified', async () => {
         const configPaths = ['configPath1', 'configPath2', 'configPath3']
         const result = await kubectl.apply(
            configPaths,
            false,
            false,
            TEST_TIMEOUT
         )
         expect(result).toBe(mockExecReturn)
         expect(exec.getExecOutput).toHaveBeenCalledWith(
            kubectlPath,
            [
               'apply',
               '-f',
               configPaths[0] + ',' + configPaths[1] + ',' + configPaths[2],
               `--timeout=${TEST_TIMEOUT}`,
               `--namespace=${testNamespace}`
            ],
            {silent: false}
         )
      })

      it('applies a configuration with force and timeout when specified', async () => {
         const configPaths = ['configPath1', 'configPath2', 'configPath3']
         const result = await kubectl.apply(
            configPaths,
            true,
            false,
            TEST_TIMEOUT
         )
         expect(result).toBe(mockExecReturn)
         expect(exec.getExecOutput).toHaveBeenCalledWith(
            kubectlPath,
            [
               'apply',
               '-f',
               configPaths[0] + ',' + configPaths[1] + ',' + configPaths[2],
               '--force',
               `--timeout=${TEST_TIMEOUT}`,
               `--namespace=${testNamespace}`
            ],
            {silent: false}
         )
      })

      it('applies a configuration with server-side and timeout when specified', async () => {
         const configPaths = ['configPath1', 'configPath2', 'configPath3']
         const result = await kubectl.apply(
            configPaths,
            false,
            true,
            TEST_TIMEOUT
         )
         expect(result).toBe(mockExecReturn)
         expect(exec.getExecOutput).toHaveBeenCalledWith(
            kubectlPath,
            [
               'apply',
               '-f',
               configPaths[0] + ',' + configPaths[1] + ',' + configPaths[2],
               '--server-side',
               `--timeout=${TEST_TIMEOUT}`,
               `--namespace=${testNamespace}`
            ],
            {silent: false}
         )
      })

      it('describes a resource', async () => {
         const resourceType = 'type'
         const resourceName = 'name'
         const result = await kubectl.describe(resourceType, resourceName)
         expect(result).toBe(mockExecReturn)
         expect(exec.getExecOutput).toHaveBeenCalledWith(
            kubectlPath,
            [
               'describe',
               `--namespace=${testNamespace}`,
               '--',
               resourceType,
               resourceName
            ],
            {silent: false}
         )

         // overrided ns
         const silent = false
         await kubectl.describe(
            resourceType,
            resourceName,
            silent,
            otherNamespace
         )
         expect(exec.getExecOutput).toHaveBeenCalledWith(
            kubectlPath,
            [
               'describe',
               `--namespace=${otherNamespace}`,
               '--',
               resourceType,
               resourceName
            ],
            {silent}
         )
      })

      it('describes a resource silently', async () => {
         const resourceType = 'type'
         const resourceName = 'name'
         const result = await kubectl.describe(resourceType, resourceName, true)
         expect(result).toBe(mockExecReturn)
         expect(exec.getExecOutput).toHaveBeenCalledWith(
            kubectlPath,
            [
               'describe',
               `--namespace=${testNamespace}`,
               '--',
               resourceType,
               resourceName
            ],
            {silent: true}
         )

         // overrided ns
         const silent = false
         await kubectl.describe(
            resourceType,
            resourceName,
            silent,
            otherNamespace
         )
         expect(exec.getExecOutput).toHaveBeenCalledWith(
            kubectlPath,
            [
               'describe',
               `--namespace=${otherNamespace}`,
               '--',
               resourceType,
               resourceName
            ],
            {silent}
         )
      })

      it('annotates resource', async () => {
         const resourceType = 'type'
         const resourceName = 'name'
         const annotation = 'annotation'
         const result = await kubectl.annotate(
            resourceType,
            resourceName,
            annotation
         )
         expect(result).toBe(mockExecReturn)
         expect(exec.getExecOutput).toHaveBeenCalledWith(
            kubectlPath,
            [
               'annotate',
               '--overwrite',
               `--namespace=${testNamespace}`,
               '--',
               resourceType,
               resourceName,
               annotation
            ],
            {silent: false}
         )

         // override ns
         await kubectl.annotate(
            resourceType,
            resourceName,
            annotation,
            otherNamespace
         )
         expect(exec.getExecOutput).toHaveBeenCalledWith(
            kubectlPath,
            [
               'annotate',
               '--overwrite',
               `--namespace=${otherNamespace}`,
               '--',
               resourceType,
               resourceName,
               annotation
            ],
            {silent: false}
         )
      })

      it('annotates files with single file', async () => {
         const file = 'file'
         const annotation = 'annotation'
         const result = await kubectl.annotateFiles(file, annotation)
         expect(result).toBe(mockExecReturn)
         expect(exec.getExecOutput).toHaveBeenCalledWith(
            kubectlPath,
            [
               'annotate',
               '-f',
               file,
               '--overwrite',
               `--namespace=${testNamespace}`,
               '--',
               annotation
            ],
            {silent: false}
         )

         // override ns
         await kubectl.annotateFiles(file, annotation, otherNamespace)
         expect(exec.getExecOutput).toHaveBeenCalledWith(
            kubectlPath,
            [
               'annotate',
               '-f',
               file,
               '--overwrite',
               `--namespace=${otherNamespace}`,
               '--',
               annotation
            ],
            {silent: false}
         )
      })

      it('annotates files with mulitple files', async () => {
         const files = ['file1', 'file2', 'file3']
         const annotation = 'annotation'
         const result = await kubectl.annotateFiles(files, annotation)
         expect(result).toBe(mockExecReturn)
         expect(exec.getExecOutput).toHaveBeenCalledWith(
            kubectlPath,
            [
               'annotate',
               '-f',
               files.join(','),
               '--overwrite',
               `--namespace=${testNamespace}`,
               '--',
               annotation
            ],
            {silent: false}
         )

         // override ns
         await kubectl.annotateFiles(files, annotation, otherNamespace)
         expect(exec.getExecOutput).toHaveBeenCalledWith(
            kubectlPath,
            [
               'annotate',
               '-f',
               files.join(','),
               '--overwrite',
               `--namespace=${otherNamespace}`,
               '--',
               annotation
            ],
            {silent: false}
         )
      })

      it('labels files with single file', async () => {
         const file = 'file'
         const labels = ['label1', 'label2']
         const result = await kubectl.labelFiles(file, labels)
         expect(result).toBe(mockExecReturn)
         expect(exec.getExecOutput).toHaveBeenCalledWith(
            kubectlPath,
            [
               'label',
               '-f',
               file,
               '--overwrite',
               `--namespace=${testNamespace}`,
               '--',
               ...labels
            ],
            {silent: false}
         )

         await kubectl.labelFiles(file, labels, otherNamespace)
         expect(exec.getExecOutput).toHaveBeenCalledWith(
            kubectlPath,
            [
               'label',
               '-f',
               file,
               '--overwrite',
               `--namespace=${otherNamespace}`,
               '--',
               ...labels
            ],
            {silent: false}
         )
      })

      it('labels files with multiple files', async () => {
         const files = ['file1', 'file2', 'file3']
         const labels = ['label1', 'label2']
         const result = await kubectl.labelFiles(files, labels)
         expect(result).toBe(mockExecReturn)
         expect(exec.getExecOutput).toHaveBeenCalledWith(
            kubectlPath,
            [
               'label',
               '-f',
               files.join(','),
               '--overwrite',
               `--namespace=${testNamespace}`,
               '--',
               ...labels
            ],
            {silent: false}
         )

         await kubectl.labelFiles(files, labels, otherNamespace)
         expect(exec.getExecOutput).toHaveBeenCalledWith(
            kubectlPath,
            [
               'label',
               '-f',
               files.join(','),
               '--overwrite',
               `--namespace=${otherNamespace}`,
               '--',
               ...labels
            ],
            {silent: false}
         )
      })

      it('gets all pods', async () => {
         expect(await kubectl.getAllPods()).toBe(mockExecReturn)
         expect(exec.getExecOutput).toHaveBeenCalledWith(
            kubectlPath,
            ['get', 'pods', '-o', 'json', `--namespace=${testNamespace}`],
            {silent: true}
         )
      })

      it('checks rollout status', async () => {
         const resourceType = 'type'
         const name = 'name'
         expect(await kubectl.checkRolloutStatus(resourceType, name)).toBe(
            mockExecReturn
         )
         expect(exec.getExecOutput).toHaveBeenCalledWith(
            kubectlPath,
            [
               'rollout',
               'status',
               `--namespace=${testNamespace}`,
               '--',
               `${resourceType}/${name}`
            ],
            {silent: false}
         )

         // override ns
         await kubectl.checkRolloutStatus(resourceType, name, otherNamespace)
         expect(exec.getExecOutput).toHaveBeenCalledWith(
            kubectlPath,
            [
               'rollout',
               'status',
               `--namespace=${otherNamespace}`,
               '--',
               `${resourceType}/${name}`
            ],
            {silent: false}
         )

         // with timeout
         await kubectl.checkRolloutStatus(
            resourceType,
            name,
            testNamespace,
            '5m'
         )
         expect(exec.getExecOutput).toHaveBeenCalledWith(
            kubectlPath,
            [
               'rollout',
               'status',
               '--timeout=5m',
               `--namespace=${testNamespace}`,
               '--',
               `${resourceType}/${name}`
            ],
            {silent: false}
         )
      })

      it('gets resource', async () => {
         const resourceType = 'type'
         const name = 'name'
         expect(await kubectl.getResource(resourceType, name)).toBe(
            mockExecReturn
         )
         expect(exec.getExecOutput).toHaveBeenCalledWith(
            kubectlPath,
            [
               'get',
               '-o',
               'json',
               `--namespace=${testNamespace}`,
               '--',
               `${resourceType}/${name}`
            ],
            {silent: false}
         )

         // override ns
         const silent = true
         await kubectl.getResource(resourceType, name, silent, otherNamespace)
         expect(exec.getExecOutput).toHaveBeenCalledWith(
            kubectlPath,
            [
               'get',
               '-o',
               'json',
               `--namespace=${otherNamespace}`,
               '--',
               `${resourceType}/${name}`
            ],
            {silent}
         )
      })

      it('executes a command', async () => {
         // no args
         const command = 'command'
         expect(await kubectl.executeCommand(command)).toBe(mockExecReturn)
         expect(exec.getExecOutput).toHaveBeenCalledWith(
            kubectlPath,
            [command, `--namespace=${testNamespace}`],
            {silent: false}
         )

         // with args
         const args = 'args'
         expect(await kubectl.executeCommand(command, args)).toBe(
            mockExecReturn
         )
         expect(exec.getExecOutput).toHaveBeenCalledWith(
            kubectlPath,
            [command, args, `--namespace=${testNamespace}`],
            {silent: false}
         )
      })

      it('deletes with single argument', async () => {
         const arg = 'argument'
         expect(await kubectl.delete(arg)).toBe(mockExecReturn)
         expect(exec.getExecOutput).toHaveBeenCalledWith(
            kubectlPath,
            ['delete', `--namespace=${testNamespace}`, '--', arg],
            {silent: false}
         )

         // override ns
         await kubectl.delete(arg, otherNamespace)
         expect(exec.getExecOutput).toHaveBeenCalledWith(
            kubectlPath,
            ['delete', `--namespace=${otherNamespace}`, '--', arg],
            {silent: false}
         )
      })

      it('deletes with multiple arguments', async () => {
         const args = ['argument1', 'argument2', 'argument3']
         expect(await kubectl.delete(args)).toBe(mockExecReturn)
         expect(exec.getExecOutput).toHaveBeenCalledWith(
            kubectlPath,
            ['delete', `--namespace=${testNamespace}`, '--', ...args],
            {silent: false}
         )

         // override ns
         await kubectl.delete(args, otherNamespace)
         expect(exec.getExecOutput).toHaveBeenCalledWith(
            kubectlPath,
            ['delete', `--namespace=${otherNamespace}`, '--', ...args],
            {silent: false}
         )
      })
   })

   it('gets new replica sets', async () => {
      const kubectl = new Kubectl(kubectlPath, testNamespace)

      const name = 'my-app-6d4cf56db6'
      const describeReturn = {
         exitCode: 0,
         stdout: `NewReplicaSet: ${name} (1/1 replicas created)`,
         stderr: ''
      }

      vi.spyOn(exec, 'getExecOutput').mockImplementationOnce(async () => {
         return describeReturn
      })

      const deployment = 'deployment'
      const result = await kubectl.getNewReplicaSet(deployment)
      expect(result).toBe(name)
   })

   it('executes with constructor flags', async () => {
      const skipTls = true
      const kubectl = new Kubectl(kubectlPath, testNamespace, skipTls)

      vi.spyOn(exec, 'getExecOutput').mockImplementation(async () => {
         return {exitCode: 0, stderr: '', stdout: ''}
      })

      const command = 'command'
      kubectl.executeCommand(command)
      expect(exec.getExecOutput).toHaveBeenCalledWith(
         kubectlPath,
         [
            command,
            '--insecure-skip-tls-verify',
            `--namespace=${testNamespace}`
         ],
         {silent: false}
      )

      const kubectlNoFlags = new Kubectl(kubectlPath)
      kubectlNoFlags.executeCommand(command)
      expect(exec.getExecOutput).toHaveBeenCalledWith(kubectlPath, [command], {
         silent: false
      })
   })
})

describe('Kubectl namespace handling', () => {
   const kubectlPath = 'kubectlPath'
   const testNamespace = 'testNamespace'
   const configPaths = 'configPaths'
   const execReturn = {exitCode: 0, stdout: 'Output', stderr: ''}

   beforeEach(() => {
      vi.spyOn(exec, 'getExecOutput').mockResolvedValue(execReturn)
   })

   const runApply = async (namespace?: string) => {
      const kubectl = new Kubectl(kubectlPath, namespace)
      return kubectl.apply(configPaths)
   }

   it.each([
      {
         namespace: undefined,
         expectedArgs: ['apply', '-f', configPaths],
         description: 'namespace omitted'
      },
      {
         namespace: '',
         expectedArgs: ['apply', '-f', configPaths],
         description: 'namespace is an empty string (default namespace)'
      },
      {
         namespace: testNamespace,
         expectedArgs: [
            'apply',
            '-f',
            configPaths,
            `--namespace=${testNamespace}`
         ],
         description: 'namespace provided'
      }
   ])(
      'handles namespace when $description',
      async ({namespace, expectedArgs}) => {
         const result = await runApply(namespace)
         expect(result).toBe(execReturn)
         expect(exec.getExecOutput).toHaveBeenCalledWith(
            kubectlPath,
            expectedArgs,
            {silent: false}
         )
      }
   )
})
