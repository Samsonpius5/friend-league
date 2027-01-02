// comeboardng.com/national opens the National League. "from" lets the owner's dashboard count visits that came through this link.
location.replace(`/?from=${/^\?from=([a-z]{1,20})$/.exec(location.search)?.[1] ?? 'national'}#/top`);
