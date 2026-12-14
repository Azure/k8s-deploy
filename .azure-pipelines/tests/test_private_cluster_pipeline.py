from contextlib import redirect_stdout
import importlib.util
import io
import json
import os
from pathlib import Path
import subprocess
import tempfile
import textwrap
import unittest
from unittest.mock import patch


PIPELINE = Path(__file__).resolve().parents[1]
COMMIT = "a" * 40
STUB = r"""#!/usr/bin/env python3
import json, os, sys
from pathlib import Path
tool, args = Path(sys.argv[0]).name, sys.argv[1:]
if tool == 'git' and args[:1] == ['-C']:
    args = args[2:]
with open(os.environ['TOOL_LOG'], 'a') as log:
    log.write(json.dumps([tool, *args]) + '\n')
if tool == 'node':
    print(os.environ['CANDIDATE_VERSION'])
    sys.exit(0)
if tool == 'git':
    if args[0] in ['fetch', 'ls-files', 'diff']:
        key = {'fetch': 'FETCH_EXIT', 'ls-files': 'TRACKED_EXIT', 'diff': 'MODIFIED_EXIT'}[args[0]]
        sys.exit(int(os.environ[key]))
    if args[0] == 'rev-parse':
        print(os.environ['FETCHED_COMMIT' if args[1] == 'FETCH_HEAD' else 'CHECKED_OUT_COMMIT'])
        sys.exit(0)
    if args[0] in ['init', 'remote', 'checkout']:
        sys.exit(0)
if tool == 'az' and args[:2] == ['aks', 'list']:
    print(os.environ['LISTING'])
    if os.environ['LOOKUP_EXIT'] != '0':
        print('AuthorizationFailed', file=sys.stderr)
    sys.exit(int(os.environ['LOOKUP_EXIT']))
if tool == 'az' and args[:2] == ['aks', 'delete']:
    if os.environ['DELETE_EXIT'] != '0':
        print('DeletionFailed', file=sys.stderr)
    sys.exit(int(os.environ['DELETE_EXIT']))
sys.exit(99)
"""


class PipelineTests(unittest.TestCase):
    def run_script(self, script, bundle_present=True, **values):
        with tempfile.TemporaryDirectory() as directory:
            root = Path(directory)
            for name in ['git', 'node', 'az']:
                tool = root / name
                tool.write_text(STUB)
                tool.chmod(0o755)
            (root / 'lib').mkdir()
            if bundle_present:
                (root / 'lib/index.js').write_text('fixture bundle\n')
            log = root / 'calls.jsonl'
            env = {
                **os.environ, 'PATH': str(root) + os.pathsep + os.environ['PATH'],
                'TOOL_LOG': str(log), 'AGENT_TEMPDIRECTORY': str(root),
                'BUILD_SOURCEBRANCH': 'refs/heads/main', 'BUILD_SOURCEVERSION': '1' * 40,
                'RELEASE_CANDIDATE_BRANCH': 'releases/v7.0.2', 'RELEASE_CANDIDATE_COMMIT': COMMIT,
                'FETCHED_COMMIT': COMMIT, 'CHECKED_OUT_COMMIT': COMMIT, 'CANDIDATE_VERSION': '7.0.2',
                'FETCH_EXIT': '0', 'TRACKED_EXIT': '0', 'MODIFIED_EXIT': '0',
                'RESOURCE_GROUP': 'shared-rg', 'CLUSTER_NAME': 'test-123',
                'LISTING': '', 'LOOKUP_EXIT': '0', 'DELETE_EXIT': '0', **values,
            }
            result = subprocess.run(
                ['bash', '-c', script], cwd=root, env=env,
                capture_output=True, text=True, timeout=10,
            )
            calls = [json.loads(line) for line in log.read_text().splitlines()] if log.exists() else []
            return result, calls

    def checkout(self, **values):
        return self.run_script((PIPELINE / 'scripts/checkout-release-candidate.sh').read_text(), **values)

    def cleanup(self, **values):
        return self.run_script((PIPELINE / 'scripts/cleanup-private-cluster.sh').read_text(), **values)

    def test_trusted_definition_checks_out_the_exact_canonical_candidate(self):
        result, calls = self.checkout()
        self.assertEqual(result.returncode, 0, result.stderr)
        self.assertIn('variable=releaseCandidateDirectory]', result.stdout)
        self.assertIn('variable=releaseCandidateValidated]true', result.stdout)
        self.assertIn(['git', 'remote', 'add', 'origin', 'https://github.com/Azure/k8s-deploy.git'], calls)
        self.assertIn(['git', 'fetch', '--no-tags', '--depth=1', 'origin', 'refs/heads/releases/v7.0.2'], calls)
        self.assertIn(['git', 'checkout', '--detach', '--quiet', COMMIT], calls)

    def test_invalid_inputs_are_rejected_before_fetch(self):
        for change in [
            {'RELEASE_CANDIDATE_BRANCH': ''}, {'RELEASE_CANDIDATE_BRANCH': 'refs/pull/549/merge'},
            {'RELEASE_CANDIDATE_BRANCH': 'refs/heads/releases/v7.0.2'},
            {'RELEASE_CANDIDATE_BRANCH': 'releases/v7.0'},
            {'RELEASE_CANDIDATE_BRANCH': 'releases/v7.0.2-rc.1'},
            {'RELEASE_CANDIDATE_BRANCH': 'releases/v7.0.2\n'},
            {'RELEASE_CANDIDATE_BRANCH': 'releases/v7.0.2; echo unsafe'},
            {'RELEASE_CANDIDATE_COMMIT': ''}, {'RELEASE_CANDIDATE_COMMIT': 'aaaaaaa'},
            {'RELEASE_CANDIDATE_COMMIT': 'A' * 40},
            {'RELEASE_CANDIDATE_COMMIT': 'g' * 40},
            {'RELEASE_CANDIDATE_COMMIT': COMMIT + 'a'},
            {'RELEASE_CANDIDATE_COMMIT': COMMIT + '\n'},
        ]:
            with self.subTest(change=change):
                result, calls = self.checkout(**change)
                self.assertNotEqual(result.returncode, 0)
                self.assertEqual(calls, [])

    def test_candidate_mismatches_and_fetch_errors_never_validate(self):
        for change in [
            {'FETCHED_COMMIT': 'b' * 40}, {'CHECKED_OUT_COMMIT': 'b' * 40},
            {'CANDIDATE_VERSION': '7.0.1'}, {'FETCH_EXIT': '1'},
        ]:
            with self.subTest(change=change):
                result, calls = self.checkout(**change)
                self.assertNotEqual(result.returncode, 0)
                self.assertNotIn('variable=releaseCandidateDirectory]', result.stdout)
                self.assertNotIn('variable=releaseCandidateValidated]true', result.stdout)
                self.assertFalse(any(call[0] == 'az' for call in calls))
                if 'CANDIDATE_VERSION' not in change:
                    self.assertFalse(any(call[0] == 'node' for call in calls))

    def test_cleanup_deletes_only_the_named_cluster_when_present(self):
        for listing in ['', 'test-123']:
            with self.subTest(listing=listing):
                result, calls = self.cleanup(LISTING=listing)
                self.assertEqual(result.returncode, 0, result.stderr)
                self.assertEqual(len(calls), 2 if listing else 1)
                self.assertEqual(calls[0], [
                    'az', 'aks', 'list', '--resource-group', 'shared-rg',
                    '--query', "[?name=='test-123'].name", '--output', 'tsv',
                ])
                if listing:
                    self.assertEqual(calls[1], ['az', 'aks', 'delete', '--yes', '--resource-group', 'shared-rg', '--name', 'test-123'])
                else:
                    self.assertIn('nothing to delete', result.stdout)

    def test_cleanup_lookup_and_deletion_errors_are_not_hidden(self):
        for change in [{'LOOKUP_EXIT': '17'}, {'LISTING': 'test-123', 'DELETE_EXIT': '23'}]:
            with self.subTest(change=change):
                result, calls = self.cleanup(**change)
                self.assertEqual(result.returncode, int(change.get('LOOKUP_EXIT', change.get('DELETE_EXIT'))))
                self.assertNotIn('nothing to delete', result.stdout)
                if 'LOOKUP_EXIT' in change:
                    self.assertIn('AuthorizationFailed', result.stderr)
                    self.assertEqual(len(calls), 1)
                else:
                    self.assertIn('DeletionFailed', result.stderr)

    def test_cleanup_requires_both_resource_identifiers_before_azure_access(self):
        for key in ['RESOURCE_GROUP', 'CLUSTER_NAME']:
            with self.subTest(key=key):
                result, calls = self.cleanup(**{key: ''})
                self.assertNotEqual(result.returncode, 0)
                self.assertEqual(calls, [])

    def test_only_a_committed_unchanged_bundle_is_accepted(self):
        pipeline = (PIPELINE / '1es-integration-tests-private.yml').read_text()
        prefix = pipeline.split('displayName: Verify prepared release bundle', 1)[0]
        script = textwrap.dedent(prefix.rsplit('- script: |\n', 1)[1])
        for change in [{}, {'TRACKED_EXIT': '1'}, {'MODIFIED_EXIT': '1'}, {'bundle_present': False}]:
            with self.subTest(change=change):
                result, _ = self.run_script(script, **change)
                self.assertEqual(result.returncode == 0, not change, result.stderr)

    def test_private_verifier_uses_explicit_resource_group_and_preserves_legacy_default(self):
        spec = importlib.util.spec_from_file_location(
            'integration_verifier', PIPELINE.parent / 'test/integration/k8s-deploy-test.py',
        )
        verifier = importlib.util.module_from_spec(spec)
        spec.loader.exec_module(verifier)
        service = {'spec': {'selector': {'app': 'nginx'}}}
        for resource_group in [None, 'shared-rg']:
            with self.subTest(resource_group=resource_group):
                args = [
                    'k8s-deploy-test.py', 'private=test-123', 'namespace=test-123',
                    'kind=Service', 'name=nginx-service', 'selectorLabels=app:nginx',
                ]
                if resource_group is not None:
                    args.append('resourceGroup=' + resource_group)
                with patch('sys.argv', args), patch.object(
                    verifier.os, 'popen',
                    return_value=io.StringIO('exitcode=0\n' + json.dumps(service)),
                ) as popen, redirect_stdout(io.StringIO()) as output:
                    verifier.main()
                popen.assert_called_once_with(
                    'az aks command invoke --resource-group '
                    + (resource_group or 'test-123')
                    + " --name test-123 --command 'kubectl get Service nginx-service -n test-123 -o json'"
                )
                self.assertIn('Test passed', output.getvalue())


if __name__ == '__main__':
    unittest.main()
