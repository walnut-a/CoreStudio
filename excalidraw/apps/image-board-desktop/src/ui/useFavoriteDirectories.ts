import { useEffect, useState } from "react";
import type { FavoriteChange, FavoriteDirectory } from "../../kernel/favoriteDirectories";
import type { KernelHttpClient } from "../client/kernelClient";
import { directoryMessage } from "./DirectoryLink";

export function useFavoriteDirectories(client?: KernelHttpClient) {
  const [items, setItems] = useState<FavoriteDirectory[]>([]);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState("");
  useEffect(() => {
    setItems([]);
    setError("");
    if (!client) return;
    let active = true;
    setBusy(true);
    client.favoriteDirectories().then(
      list => { if (active) setItems(list); },
      err => { if (active) setError(directoryMessage(err)); },
    ).finally(() => { if (active) setBusy(false); });
    return () => { active = false; };
  }, [client]);

  async function update(change: FavoriteChange) {
    if (!client || busy) return false;
    setBusy(true);
    setError("");
    try {
      setItems(await client.favoriteDirectories(change));
      return true;
    } catch (err) {
      setError(directoryMessage(err));
      return false;
    } finally {
      setBusy(false);
    }
  }
  return { items, error, setError, busy, update };
}
