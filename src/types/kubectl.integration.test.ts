import {createServer, Server} from 'node:http'
import {AddressInfo} from 'node:net'
import {Kubectl} from './kubectl.js'

// Opt in with KUBECTL_TEST_BINARY=/absolute/path/to/kubectl. Requests go only
// to an ephemeral loopback API, using an empty kubeconfig, never a real cluster.
const binary = process.env.KUBECTL_TEST_BINARY

describe.skipIf(!binary)(
   'kubectl option parsing against an isolated API',
   () => {
      let server: Server
      let kubectl: Kubectl
      let deleted = false
      const requests: {method: string; url: URL}[] = []
      const deployment = {
         apiVersion: 'apps/v1',
         kind: 'Deployment',
         metadata: {
            name: 'web-canary',
            namespace: 'production',
            uid: 'test-uid'
         },
         spec: {replicas: 1}
      }

      beforeAll(async () => {
         server = createServer((req, res) => {
            const url = new URL(req.url, 'http://localhost')
            requests.push({method: req.method, url})
            res.setHeader('Content-Type', 'application/json')
            let body: object
            switch (url.pathname) {
               case '/api':
                  body = {
                     kind: 'APIVersions',
                     apiVersion: 'v1',
                     versions: ['v1']
                  }
                  break
               case '/apis':
                  body = {
                     kind: 'APIGroupList',
                     apiVersion: 'v1',
                     groups: [
                        {
                           name: 'apps',
                           versions: [{groupVersion: 'apps/v1', version: 'v1'}],
                           preferredVersion: {
                              groupVersion: 'apps/v1',
                              version: 'v1'
                           }
                        }
                     ]
                  }
                  break
               case '/api/v1':
               case '/apis/apps/v1':
                  body = {
                     kind: 'APIResourceList',
                     apiVersion: 'v1',
                     groupVersion:
                        url.pathname === '/api/v1' ? 'v1' : 'apps/v1',
                     resources:
                        url.pathname === '/api/v1'
                           ? []
                           : [
                                {
                                   name: 'deployments',
                                   singularName: 'deployment',
                                   namespaced: true,
                                   kind: 'Deployment',
                                   verbs: ['get', 'list', 'delete']
                                }
                             ]
                  }
                  break
               case '/apis/apps/v1/namespaces/production/deployments':
                  body = {
                     apiVersion: 'apps/v1',
                     kind: 'DeploymentList',
                     items: [deployment]
                  }
                  break
               case '/apis/apps/v1/namespaces/production/deployments/web-canary':
                  if (deleted) {
                     res.statusCode = 404
                     body = {
                        apiVersion: 'v1',
                        kind: 'Status',
                        status: 'Failure',
                        reason: 'NotFound',
                        code: 404
                     }
                     break
                  }
                  if (req.method === 'DELETE') deleted = true
                  body =
                     req.method === 'DELETE'
                        ? {
                             apiVersion: 'v1',
                             kind: 'Status',
                             status: 'Success',
                             code: 200
                          }
                        : deployment
                  break
               default:
                  res.statusCode = 404
                  body = {
                     apiVersion: 'v1',
                     kind: 'Status',
                     status: 'Failure',
                     reason: 'NotFound',
                     code: 404
                  }
            }
            res.end(JSON.stringify(body))
         })
         await new Promise<void>((resolve) =>
            server.listen(0, '127.0.0.1', resolve)
         )
         const endpoint = `http://127.0.0.1:${(server.address() as AddressInfo).port}`
         class IsolatedKubectl extends Kubectl {
            protected execute(args: string[]) {
               return super.execute(
                  [
                     '--kubeconfig=/dev/null',
                     `--server=${endpoint}`,
                     '--request-timeout=2s',
                     ...args
                  ],
                  true
               )
            }
         }
         kubectl = new IsolatedKubectl(binary, 'production')
      })

      afterAll(async () => {
         await new Promise<void>((resolve, reject) =>
            server.close((err) => (err ? reject(err) : resolve()))
         )
      })

      beforeEach(() => {
         requests.length = 0
         deleted = false
      })

      it('still deletes exactly the named resource', async () => {
         await kubectl.delete(['Deployment', 'web-canary'], undefined, '1s')
         expect(
            requests
               .filter(({method}) => method === 'DELETE')
               .map(({url}) => url.pathname)
         ).toEqual([
            '/apis/apps/v1/namespaces/production/deployments/web-canary'
         ])
      })

      it.each([
         '--selector=app!=zzz-canary',
         '--selector=app!=zzz-baseline',
         '--selector=app!=zzz-green',
         '--all',
         '-A',
         '--filename=/tmp/untrusted.yaml'
      ])('never expands %s into collection deletion', async (name) => {
         await expect(
            kubectl.delete(['Deployment', name], undefined, '1s')
         ).rejects.toThrow()
         expect(
            requests.some(({url}) => url.searchParams.has('labelSelector'))
         ).toBe(false)
         expect(
            requests.some(({url}) => url.pathname.endsWith('/deployments'))
         ).toBe(false)
         expect(
            requests.some(
               ({method, url}) =>
                  method === 'DELETE' && url.pathname.endsWith('/web-canary')
            )
         ).toBe(false)
      })
   }
)
