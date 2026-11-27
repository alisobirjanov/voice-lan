/** Квадрат с первой буквой ника; зелёное кольцо — человек говорит. */
export default function Avatar(props: { nick: string; talking?: boolean }) {
  return (
    <div
      class="w-34px h-34px rounded-8px shrink-0 flex items-center justify-center bg-raised text-13px font-bold uppercase"
      classList={{
        'ring-2 ring-live text-live': props.talking,
        'text-muted': !props.talking
      }}
    >
      {props.nick.charAt(0)}
    </div>
  )
}
