import json
import unittest
from unittest.mock import MagicMock
import modal
from app_modal import session, image

class Contract(unittest.TestCase):
    def test_image(self):
        self.assertIsNotNone(image(modal))

    def test_reuse_and_teardown(self):
        for online in (True, False):
            api = MagicMock()
            vm = api.Sandbox.create.return_value
            proc = vm.exec.return_value
            proc.stdout = [b'{"ok":true,"text":"hello"}']
            proc.wait.return_value = 0
            replies = []
            lines = iter(map(json.dumps, [{"online":online}, {"op":"list"}, {"op":"read","path":"file"}, {"op":"close"}]))
            session(lines, replies.append, api)
            self.assertEqual(vm.exec.call_count, 2)
            vm.terminate.assert_called_once_with(wait=True)
            api.Sandbox.create.assert_called_once()
            opts = api.Sandbox.create.call_args.kwargs
            self.assertEqual(opts["runtime"],"vm")
            self.assertEqual(opts["timeout"],900)
            self.assertEqual(opts["block_network"],not online)
            self.assertFalse({"env","volumes","secrets","encrypted_ports","unencrypted_ports"} & set(opts))
            self.assertEqual(len(replies),3)

    def test_bad_request_stops(self):
        api = MagicMock()
        with self.assertRaises(ValueError):
            session(iter(['{"online":false}', '{"op":"other"}']), print, api)
        api.Sandbox.create.return_value.terminate.assert_called_once()

if __name__=="__main__":
    unittest.main()
