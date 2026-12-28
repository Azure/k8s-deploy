import {vi} from 'vitest'
vi.mock('fs')

import * as fileUtils from './fileUtils.js'
import * as manifestUpdateUtils from './manifestUpdateUtils.js'
import * as path from 'path'
import * as fs from 'fs'
import * as yaml from 'js-yaml'

describe('manifestUpdateUtils', () => {
   vi.spyOn(fileUtils, 'moveFileToTmpDir').mockImplementation((filename) => {
      return path.join('/tmp', filename)
   })
   vi.spyOn(fs, 'writeFileSync').mockImplementation(() => {})
   vi.spyOn(fs, 'readFileSync').mockImplementation((filename) => {
      return 'test contents'
   })

   it('should place all files within the temp dir with the same path that they have in the repo', () => {
      const originalFilePaths: string[] = [
         'path/in/repo/test.txt',
         'path/deeper/in/repo/test.txt'
      ]
      const expected: string[] = [
         '/tmp/path/in/repo/test.txt',
         '/tmp/path/deeper/in/repo/test.txt'
      ]
      const newFilePaths =
         manifestUpdateUtils.moveFilesToTmpDir(originalFilePaths)
      expect(newFilePaths).toEqual(expected)
   })

   it.each([
      ['localhost:5000/app:v2', 'localhost:5000/app:v1'],
      ['localhost:5000/app', 'localhost:5000/app:v1'],
      ['localhost:5000/app@sha256:abc', 'localhost:5000/app:v1'],
      ['contoso.azurecr.io/app:v2@sha256:abc', 'contoso.azurecr.io/app:v1']
   ])(
      'should only substitute %s into containers using that image',
      (newImage, oldImage) => {
         const sidecar = oldImage.replace('/app:', '/sidecar:')
         vi.mocked(fs.readFileSync).mockReturnValueOnce(
            yaml.dump({
               kind: 'Deployment',
               spec: {
                  template: {
                     spec: {containers: [{image: oldImage}, {image: sidecar}]}
                  }
               }
            })
         )
         vi.mocked(fs.writeFileSync).mockClear()
         vi.stubEnv('INPUT_IMAGES', newImage)

         manifestUpdateUtils.updateManifestFiles(['deployment.yaml'])

         const written = vi.mocked(fs.writeFileSync).mock.calls[0][1] as string
         expect(
            (yaml.load(written) as any).spec.template.spec.containers
         ).toEqual([{image: newImage}, {image: sidecar}])
         vi.unstubAllEnvs()
      }
   )
})
