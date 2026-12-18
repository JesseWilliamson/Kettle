import inspect
import json
import unittest
from unittest.mock import MagicMock

import modal
from modal_runner import dispatch

class Bridge(unittest.TestCase):
    def test_development(self):
        for suite in ("node","python"):
            sdk = MagicMock()
            vm = sdk.Sandbox.create.return_value
            proc = vm.exec.return_value
            proc.stdout=[b'{"exit":0,"log":"passed"}']
            proc.wait.return_value=0
            job={"suite":suite,"files":{"a.txt":"example"}}
            self.assertEqual(json.loads(dispatch(job,sdk))["exit"],0)
            self.assertIn("unittest", vm.exec.call_args.args[-1])
            self.assertEqual(json.loads(proc.stdin.write.call_args.args[0]),job)
            self.assertTrue(sdk.Sandbox.create.call_args.kwargs["block_network"])
            self.assertEqual(sdk.Sandbox.create.call_args.kwargs["runtime"],"vm")
            vm.terminate.assert_called_once_with(wait=True)
            if suite=="node":
                args=sdk.Image.from_registry.call_args
                modal.Image.from_registry(*args.args,**args.kwargs).entrypoint([])

    def test_contract_and_teardown(self):
        for output, code in [([b'OK'],0),([b'x'*32001],0),([b''],1)]:
            sdk=MagicMock()
            vm=sdk.Sandbox.create.return_value
            proc=vm.exec.return_value
            proc.stdout=output
            proc.wait.return_value=code
            job=dict(program='print("OK")',data={"note":"only this file"})
            if code or len(output[0])>32000:
                with self.assertRaises((ValueError,RuntimeError)):
                    dispatch(job,sdk)
            else:
                self.assertEqual(dispatch(job,sdk),'OK')
            spec=sdk.Sandbox.create.call_args.kwargs
            inspect.signature(modal.Sandbox.create).bind(**spec)
            inspect.signature(modal.Sandbox.exec).bind(vm,*vm.exec.call_args.args,**vm.exec.call_args.kwargs)
            self.assertEqual(spec["runtime"],"vm")
            self.assertTrue(spec["block_network"])
            self.assertEqual(spec["timeout"],45)
            self.assertFalse({"volumes","secrets","env"} & set(spec))
            self.assertEqual(json.loads(proc.stdin.write.call_args.args[0]),job)
            vm.terminate.assert_called_once_with(wait=True)
if __name__ == '__main__':
    unittest.main()
