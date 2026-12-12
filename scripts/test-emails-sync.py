"""Odd or broken data from iContact must never lose words, lose emails or leave a half-finished archive."""
import copy, importlib.util, json, sys, tempfile
from pathlib import Path

spec = importlib.util.spec_from_file_location('sync', Path(__file__).with_name('sync-emails.py'))
sync = importlib.util.module_from_spec(spec)
spec.loader.exec_module(sync)
text = lambda source: sync.words(sync.clean(source))

assert text('<p>Before</p><img src="https://x.example/p.gif" style="display:none"><br style="display:none"><p>After</p>') == 'Before After'
assert text('<p>Good morning [fname], hello</p><p>[fname], read this</p>') == 'Good morning neighbor, hello Neighbor, read this'
assert text('<p>Kept</p><p>To stop these, unsubscribe here.</p><p>Drop content blocks here</p>') == 'Kept'
assert sync.clean('<p><strong>a<em>b</strong>c</em></p><script>x</script><p onclick="x()"><a href="javascript:x">d</a></p>') == [['p', '<strong>a<em>b</em></strong><em>c</em>', ''], ['p', 'd', '']]
assert sync.summary(sync.clean('<p>Short flyer text</p>')) == 'Short flyer text'

long = 'The City Commission votes on the water rates this Wednesday and I want every resident to know what it costs. '
message = lambda i, subject, body: {'messageId': i, 'subject': subject, 'htmlBody': body}
send = lambda i, day, people=900, lists='1', status='released': {'messageId': i, 'status': status, 'releasedTime': f'2027-01-{day:02}T09:00:00-05:00', 'recipientCount': str(people), 'includeListIds': lists}
messages = [message('1', 'Water rates', f'<p>{long * 3}</p>'), message('2', 'Reminder: Water rates', f'<p>{long * 3}Tonight.</p>'), message('3', 'New date: Water rates', f'<p>{long * 3}Friday.</p>'), message('4', 'Test', f'<p>{long}</p>'), message('5', 'Flyer', '<p>Join us</p>')]
sends = [send('1', 2), send('2', 4), send('3', 5), send('4', 6, people=3), send('5', 7)]
items = sync.collect(messages, sends)
assert [(i['subject'], i['dates']) for i in items] == [('Flyer', ['2027-01-07']), ('New date: Water rates', ['2027-01-05']), ('Water rates', ['2027-01-02', '2027-01-04'])]


def run(data, saved):
    """One sync against a temporary archive. Returns what is saved afterwards, or None if the run refused."""
    with tempfile.TemporaryDirectory() as folder:
        sync.OUT, sync.PICTURES = Path(folder) / 'emails.json', Path(folder) / 'pictures'
        source = Path(folder) / 'export.json'
        source.write_text(json.dumps(data))
        sync.OUT.write_text(json.dumps({'items': saved}))
        before = sync.OUT.read_text()
        sys.argv = ['sync', '--from', str(source)]
        try:
            sync.main()
        except SystemExit:
            assert sync.OUT.read_text() == before, 'a refused run must not change the archive'
            return None
        return json.loads(sync.OUT.read_text())['items']


data = {'messages': messages, 'sends': sends}
assert run(data, items) == items, 'the same data gives the same archive'
assert run({'messages': messages[:1], 'sends': sends[:1]}, items) is None, 'half of a page went missing'
gone = {'messages': messages[:4], 'sends': sends[:4]}
assert [i['slug'] for i in run(gone, items)] == [i['slug'] for i in items], 'an email deleted in iContact stays'
bad = copy.deepcopy(data)
bad['messages'].append(message('6', 'Bad', '<p>Dear [lname]</p>'))
bad['sends'].append(send('6', 8))
assert run(bad, items) is None
print('Email sync: odd markup, resends, missing emails and bad data all handled.')
