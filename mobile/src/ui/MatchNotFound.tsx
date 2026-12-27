import { useNav } from '../state/context';
import { Btn, Page, StateScreen } from './kit';

/**
 * Estado único quando a tela depende de `matchId` e ele falta ou a partida não
 * existe. Nunca cai em outra partida.
 */
export function MatchNotFound() {
  const nav = useNav();
  const back = () => {
    if (nav.canGoBack) {
      nav.back();
      return;
    }
    nav.reset('matches');
  };
  return (
    <Page brandHeader title="Partida">
      <StateScreen
        icon="alert"
        title="Partida não encontrada"
        text="Abra a partida pela sua lista de partidas para continuar."
        actions={
          <Btn tone="primary" onPress={back}>
            Voltar
          </Btn>
        }
      />
    </Page>
  );
}
