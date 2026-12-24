"""Relay raw PTY bytes on stdio. FD 3 carries only big-endian (cols, rows) pairs."""
import errno
import fcntl
import os
import pty
import select
import signal
import struct
import subprocess
import sys
import termios
import time


def resize(cols, rows):
    fcntl.ioctl(master, termios.TIOCSWINSZ, struct.pack("HHHH", rows, cols, 0, 0))


def stop(*_):
    raise SystemExit(1)


def relay():
    control = b""
    pending = b""
    os.set_blocking(master, False)
    while True:
        reads = [master, 3, wake]
        if not pending:
            reads.append(0)
        ready, writable, _ = select.select(reads, [master] if pending else [], [])
        if master in ready:
            try:
                data = os.read(master, 16384)
            except OSError as exc:
                if exc.errno == errno.EIO:
                    return
                raise
            if not data:
                return
            while data:
                data = data[os.write(1, data):]
        if wake in ready:
            os.read(wake, 4096)
            # An adopted job can exit while the interactive shell is still running.
            if reap() is not None:
                return
        if 3 in ready:
            data = os.read(3, 4096)
            if not data:
                return
            control += data
            while len(control) >= 4:
                resize(*struct.unpack(">HH", control[:4]))
                control = control[4:]
        if 0 in ready:
            pending = os.read(0, 16384)
            if not pending:
                return
        if writable:
            try:
                pending = pending[os.write(master, pending):]
            except BlockingIOError:
                continue


def reap(block=False):
    global shell_status
    while True:
        try:
            child, status = os.waitpid(-1, 0 if block else os.WNOHANG)
            block = False
        except ChildProcessError:
            break
        if not child:
            break
        if child == pid:
            shell_status = status
    return shell_status


def children():
    # The Linux subreaper adopts grandchildren as each parent exits, even
    # when a job has detached from the TTY or created another session.
    with open(children_path, encoding="ascii") as listing:
        return set(map(int, listing.read().split()))


def session_members():
    # On other Unix systems the controlling TTY can already be gone.
    members = set()
    listing = subprocess.run(
        ["/bin/ps", "-ax", "-o", "pid="], stdout=subprocess.PIPE, check=True,
    )
    for member in map(int, listing.stdout.split()):
        try:
            if os.getsid(member) == pid:
                members.add(member)
        except OSError:  # gone, or another user's
            continue
    return members


def cleanup():
    os.close(master)
    deadline = time.monotonic() + 0.2
    foreign = set()
    while True:
        reap()
        jobs = (children() if subreaper else session_members()) - foreign
        if shell_status is None:
            jobs.add(pid)
        if not jobs:
            return exit_code(shell_status)
        remaining = deadline - time.monotonic()
        sig = signal.SIGTERM if remaining > 0 else signal.SIGKILL
        for job in jobs:
            try:
                os.kill(job, sig)
            except ProcessLookupError:
                continue
            except OSError:
                # Another user's (sudo): it can't be stopped from here, so it isn't waited for.
                foreign.add(job)
        # Recheck ownership after each exit. PID reuse is impossible for
        # our children until waitpid has collected their status.
        if subreaper:
            if sig == signal.SIGKILL:
                reap(block=True)
            elif select.select([wake], [], [], remaining)[0]:
                os.read(wake, 4096)
        elif sig == signal.SIGKILL:
            if shell_status is None:
                return exit_code(os.waitpid(pid, 0)[1])
            return exit_code(shell_status)
        else:
            time.sleep(min(0.02, remaining))


def exit_code(status):
    return os.WEXITSTATUS(status) if os.WIFEXITED(status) else 128 + os.WTERMSIG(status)


shell, cols, rows = sys.argv[1:]
master, slave = pty.openpty()
resize(int(cols), int(rows))
wake, notify = os.pipe()
os.set_blocking(notify, False)
signal.set_wakeup_fd(notify)
signal.signal(signal.SIGCHLD, lambda *_: None)
shell_status = None
children_path = f"/proc/self/task/{os.getpid()}/children"
subreaper = sys.platform.startswith("linux") and os.access(children_path, os.R_OK)
if subreaper:
    import ctypes
    PR_SET_CHILD_SUBREAPER = 36
    libc = ctypes.CDLL(None, use_errno=True)
    if libc.prctl(PR_SET_CHILD_SUBREAPER, 1, 0, 0, 0) != 0:
        raise OSError(ctypes.get_errno(), "could not supervise terminal children")
pid = os.fork()
if pid == 0:
    os.close(master)
    os.setsid()
    fcntl.ioctl(slave, termios.TIOCSCTTY, 0)
    os.write(3, b"1")
    os.close(3)
    for fd in range(3):
        os.dup2(slave, fd)
    os.close(slave)
    signal.signal(signal.SIGPIPE, signal.SIG_DFL)
    os.execvpe(shell, [shell, "-l"], os.environ)

os.close(slave)
signal.signal(signal.SIGTERM, stop)
signal.signal(signal.SIGHUP, stop)
try:
    relay()
finally:
    signal.signal(signal.SIGTERM, signal.SIG_IGN)
    signal.signal(signal.SIGHUP, signal.SIG_IGN)
    sys.exit(cleanup())
