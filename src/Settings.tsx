import * as Dialog from "@radix-ui/react-dialog";
import { useEffect, useState } from "react";
import {
  Settings as Gear,
  RefreshCw,
  ChevronDown,
  X,
  Moon,
  Film,
  Music2,
} from "lucide-react";

export const rates = ["128 kbps", "192 kbps", "256 kbps", "320 kbps"];
export const sizes = ["720p", "1080p", "Original"];

function waitFor(worker: ServiceWorker, target: "installed" | "activated") {
  return new Promise<void>((resolve, reject) => {
    const timer = setTimeout(() => finish(false), 60000);
    function finish(ok: boolean) {
      clearTimeout(timer);
      worker.removeEventListener("statechange", check);
      if (ok) resolve();
      else reject(new Error("Update did not finish"));
    }
    function check() {
      if (worker.state === target || worker.state === "activated") finish(true);
      else if (worker.state === "redundant") finish(false);
    }
    worker.addEventListener("statechange", check);
    check();
  });
}

type Props = {
  dark: boolean;
  toggle: () => void;
  size: string;
  setSize: (size: string) => void;
  quality: string;
  setRate: (rate: string) => void;
  hasWork: boolean;
  disabled: boolean;
};

export function Settings({
  dark,
  toggle,
  size,
  setSize,
  quality,
  setRate,
  hasWork,
  disabled,
}: Props) {
  const [waiting, setWaiting] = useState<ServiceWorker>();
  const [checking, setChecking] = useState(false);
  const [status, setStatus] = useState("");
  const [reload, setReload] = useState(false);

  useEffect(() => {
    if (!("serviceWorker" in navigator)) return;
    const changed = () => setReload(true);
    navigator.serviceWorker.addEventListener("controllerchange", changed);
    return () =>
      navigator.serviceWorker.removeEventListener("controllerchange", changed);
  }, []);

  async function update() {
    if (!("serviceWorker" in navigator)) {
      setStatus(
        "App updates require a browser with service worker support over HTTPS.",
      );
      return;
    }
    setChecking(true);
    try {
      if (reload || waiting) {
        setStatus("Applying update…");
        if (!reload && waiting) {
          waiting.postMessage({ type: "SKIP_WAITING" });
          await waitFor(waiting, "activated");
        }
        window.location.reload();
        return;
      }
      setStatus("Checking for updates…");
      const registration = await navigator.serviceWorker.getRegistration(
        import.meta.env.BASE_URL,
      );
      if (!registration) {
        setStatus("Pantools is still setting up. Try again in a moment.");
        return;
      }
      if (!registration.waiting && !registration.installing) {
        if (!navigator.onLine) {
          setStatus("Connect to the internet to check for updates.");
          return;
        }
        await registration.update();
      }
      const next = registration.installing;
      if (next) {
        setStatus("Downloading update…");
        await waitFor(next, "installed");
      }
      if (registration.waiting) {
        setWaiting(registration.waiting);
        setStatus("Update ready.");
      } else setStatus("Pantools is up to date.");
    } catch {
      setWaiting(undefined);
      setStatus(
        "Couldn’t complete the update. Check your connection and try again.",
      );
    } finally {
      setChecking(false);
    }
  }
  const ready = !!waiting || reload;
  return (
    <Dialog.Root>
      <Dialog.Trigger aria-label="Settings" disabled={disabled}>
        <Gear />
      </Dialog.Trigger>
      <Dialog.Portal>
        <Dialog.Overlay className="shade" />
        <Dialog.Content className="modal settings">
          <div className="row">
            <Dialog.Title>Settings</Dialog.Title>
            <Dialog.Close
              disabled={checking && ready}
              aria-label="Close settings"
            >
              <X />
            </Dialog.Close>
          </div>
          <Dialog.Description>
            Preferences are saved on this device.
          </Dialog.Description>
          <button
            className="pref"
            role="switch"
            aria-checked={dark}
            onClick={toggle}
          >
            <Moon />
            Dark mode
            <span className="switch" />
          </button>
          <label className="pref">
            <Film />
            New project size
            <span>
              {size}
              <ChevronDown />
            </span>
            <select
              aria-label="New project size"
              value={size}
              onChange={(e) => setSize(e.target.value)}
            >
              {sizes.map((x) => (
                <option key={x}>{x}</option>
              ))}
            </select>
          </label>
          <label className="pref">
            <Music2 />
            MP3 quality
            <span>
              {quality}
              <ChevronDown />
            </span>
            <select
              aria-label="MP3 quality"
              value={quality}
              onChange={(e) => setRate(e.target.value)}
            >
              {rates.map((x) => (
                <option key={x}>{x}</option>
              ))}
            </select>
          </label>
          <div role="status">
            {ready && !checking ? "Update ready." : status}
            {ready && hasWork && !checking && (
              <p>
                Reloading clears your current files, edits and session history.
                Export and save anything you want to keep first.
              </p>
            )}
          </div>
          <button
            className="primary full"
            disabled={checking || disabled}
            onClick={update}
          >
            <RefreshCw className={checking ? "spin" : ""} />
            {ready ? "Apply update and reload" : "Update app"}
          </button>
          {ready && (
            <Dialog.Close className="full" disabled={checking}>
              Later
            </Dialog.Close>
          )}
        </Dialog.Content>
      </Dialog.Portal>
    </Dialog.Root>
  );
}
